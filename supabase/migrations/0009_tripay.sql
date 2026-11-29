-- =====================================================================
-- Cek Proxy DM Digital — pembayaran otomatis lewat Tripay
-- Jalankan di Supabase: Dashboard → SQL Editor → New query → paste → Run
--
-- Sampai sekarang semua pembayaran manual: customer transfer nominal unik,
-- pemilik mencocokkan mutasi, lalu menyetujui invoice. Migrasi ini membuka
-- jalur kedua — payment gateway — tanpa membongkar jalur manual:
--
--   metode 'qris' | 'bca' | 'bri'  → tetap manual, persis seperti sebelumnya
--   metode 'tripay:<CHANNEL>'      → dibayar lewat Tripay, dikonfirmasi callback
--
-- Nominal unik 3 digit tidak dipakai di jalur Tripay (gateway yang
-- mencocokkan transaksinya lewat reference), tapi kolomnya tetap terisi
-- supaya total_rp — yang generated column — tidak perlu diubah.
--
-- Idempoten: aman dijalankan berulang kali.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Kolom jejak Tripay
-- ---------------------------------------------------------------------
alter table public.invoices add column if not exists tripay_reference   text;
alter table public.invoices add column if not exists tripay_checkout_url text;
alter table public.invoices add column if not exists tripay_paid_at     timestamptz;

comment on column public.invoices.tripay_reference is
  'Nomor referensi transaksi di Tripay. Null = invoice jalur manual.';
comment on column public.invoices.tripay_checkout_url is
  'Halaman bayar Tripay untuk invoice ini.';
comment on column public.invoices.tripay_paid_at is
  'Saat callback Tripay menyatakan PAID. Beda dari paid_claimed_at, yang hanya pengakuan customer.';

-- Satu reference Tripay hanya boleh menempel di satu invoice. Ini yang
-- membuat callback ganda tidak bisa menghasilkan dua pesanan.
create unique index if not exists invoices_tripay_reference_key
  on public.invoices (tripay_reference)
  where tripay_reference is not null;

-- ---------------------------------------------------------------------
-- 2. Metode baru: tripay:<CHANNEL>
-- ---------------------------------------------------------------------
-- Daftar channel Tripay (QRIS, BRIVA, BCAVA, …) bisa berubah sewaktu-waktu
-- dan ditentukan di dashboard Tripay, jadi yang dicek di sini hanya
-- bentuknya — bukan daftar channel-nya. Aplikasi tetap memvalidasi channel
-- terhadap daftar yang dikirim API Tripay sebelum invoice dibuat.
do $$
begin
  if exists (select 1 from pg_constraint where conname = 'invoices_metode_check') then
    alter table public.invoices drop constraint invoices_metode_check;
  end if;

  alter table public.invoices add constraint invoices_metode_check
    check (
      metode in ('qris','bca','bri')
      or metode ~ '^tripay:[A-Z0-9_]{2,30}$'
    );
end $$;

-- ---------------------------------------------------------------------
-- 3. Simpan hasil pembuatan transaksi Tripay
-- ---------------------------------------------------------------------
-- Dipanggil tepat setelah Tripay mengembalikan reference + checkout_url.
-- Hanya berlaku untuk invoice yang memang masih menunggu bayar: kalau
-- invoice sudah batal / kedaluwarsa / lunas, hasilnya false dan aplikasi
-- tidak akan mengarahkan customer ke halaman bayar yang sudah tidak sah.
create or replace function public.set_invoice_tripay(
  p_invoice_id uuid,
  p_reference text,
  p_checkout_url text
)
returns boolean
language plpgsql
set search_path = public
as $$
declare
  v_ok boolean;
begin
  update invoices
     set tripay_reference = p_reference,
         tripay_checkout_url = p_checkout_url
   where id = p_invoice_id
     and status = 'menunggu_bayar'
     and tripay_reference is null
  returning true into v_ok;

  return coalesce(v_ok, false);
end;
$$;

-- ---------------------------------------------------------------------
-- 4. Callback Tripay: tandai benar-benar lunas
-- ---------------------------------------------------------------------
-- Beda dari mark_invoice_paid (yang hanya pengakuan customer "saya sudah
-- transfer"), ini pernyataan gateway bahwa uangnya masuk.
--
-- Idempoten dan tahan callback ganda:
--   * invoice sudah 'disetujui'  → kembalikan apa adanya, jangan sentuh
--   * invoice masih menunggu     → set tripay_paid_at + status menunggu_verifikasi
--
-- Status akhirnya sengaja BUKAN 'disetujui'. Menyetujui berarti mengklaim
-- akun dan membuat pesanan, dan itu urusan approve_invoice — fungsi ini
-- hanya mencatat bahwa uangnya sudah diterima. Kalau pemenuhan otomatis
-- gagal (stok habis, lokasi harus disiapkan manual), invoice berhenti di
-- 'menunggu_verifikasi' dengan tripay_paid_at terisi, dan pemilik melihat
-- jelas bahwa ini sudah dibayar sungguhan.
create or replace function public.mark_invoice_paid_tripay(
  p_reference text,
  p_merchant_ref text
)
returns public.invoices
language plpgsql
set search_path = public
as $$
declare
  v_inv invoices;
begin
  select * into v_inv
    from invoices
   where invoice_no = p_merchant_ref
   for update;

  if not found then
    raise exception 'INVOICE_NOT_FOUND';
  end if;

  -- Reference milik invoice lain → callback tidak sah, jangan diproses.
  if v_inv.tripay_reference is not null and v_inv.tripay_reference <> p_reference then
    raise exception 'INVOICE_STATUS_INVALID';
  end if;

  if v_inv.status in ('disetujui') then
    return v_inv;
  end if;

  if v_inv.status in ('ditolak','dibatalkan') then
    raise exception 'INVOICE_STATUS_INVALID';
  end if;

  update invoices
     set status = 'menunggu_verifikasi',
         tripay_reference = p_reference,
         tripay_paid_at = coalesce(tripay_paid_at, now()),
         paid_claimed_at = coalesce(paid_claimed_at, now())
   where id = v_inv.id
  returning * into v_inv;

  return v_inv;
end;
$$;

-- ---------------------------------------------------------------------
-- 5. Izin: service_role saja
-- ---------------------------------------------------------------------
revoke all on function public.set_invoice_tripay(uuid, text, text) from public, anon, authenticated;
grant execute on function public.set_invoice_tripay(uuid, text, text) to service_role;

revoke all on function public.mark_invoice_paid_tripay(text, text) from public, anon, authenticated;
grant execute on function public.mark_invoice_paid_tripay(text, text) to service_role;

notify pgrst, 'reload schema';
