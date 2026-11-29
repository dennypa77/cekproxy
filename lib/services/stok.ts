import "server-only";
import { db, type Invoice, type WebshareAccount } from "../db";
import { findItem } from "../pricing";
import { akunCocok, pilihAkun, poolRotatingSiap } from "../stok-match";

/*
 * Ketersediaan stok.
 *
 * Sebelum ada berkas ini, checkout tidak pernah memeriksa apakah kita punya
 * akun yang bisa melayani paket yang dibeli: siapa pun bisa membeli SKU apa
 * pun, dan pemilik baru tahu saat hendak menyetujui invoice. Selama
 * persetujuan masih manual, itu hanya merepotkan — pemilik melihatnya dan
 * bisa mengurus. Begitu pembayaran dikonfirmasi gateway secara otomatis,
 * hal yang sama berarti uang masuk tanpa ada yang bisa dikirim, tengah
 * malam, tanpa seorang pun tahu.
 */

export interface StokKatalog {
  /** SKU statis yang punya minimal satu akun cocok. */
  tersedia: Set<string>;
  /** Pool rotating siap melayani. */
  rotatingSiap: boolean;
}

/**
 * Hitung SKU mana saja yang bisa dilayani sekarang.
 *
 * Perhatikan: satu akun bisa muncul sebagai stok untuk beberapa SKU
 * sekaligus (akun 100 IP cocok untuk paket 50 IP maupun 100 IP), jadi angka
 * ini tidak boleh dijumlahkan sebagai total stok. Yang dijawabnya cuma satu
 * pertanyaan, dan itu memang pertanyaan yang dibutuhkan checkout: "paket ini
 * bisa saya layani sekarang atau tidak?"
 */
export function hitungStok(accounts: WebshareAccount[], skuList: string[]): StokKatalog {
  const tersedia = new Set<string>();

  for (const sku of skuList) {
    const item = findItem(sku);
    if (!item || item.produk !== "statis") continue;
    // Longgar: ini cuma menentukan tombol "Beli" muncul atau tidak.
    if (accounts.some((account) => akunCocok(account, item, false))) tersedia.add(sku);
  }

  return { tersedia, rotatingSiap: poolRotatingSiap(accounts) };
}

/** Stok untuk daftar SKU, langsung dari database. */
export async function stokUntuk(skuList: string[]): Promise<StokKatalog> {
  return hitungStok(await db().listAccounts(), skuList);
}

/**
 * Paket ini bisa dilayani sekarang?
 *
 * Perpanjangan selalu bisa: pesanannya sudah ada beserta akunnya, dan
 * extend_order hanya menggeser tanggal tanpa menyentuh pool.
 */
export async function stokTersedia(sku: string, perpanjangan: boolean): Promise<boolean> {
  if (perpanjangan) return true;

  const item = findItem(sku);
  if (!item) return false;

  const accounts = await db().listAccounts();
  if (item.produk === "rotating") return poolRotatingSiap(accounts);
  // Gerbang checkout memakai aturan longgar, sama dengan yang menentukan
  // tombol "Beli" tampil — kalau tidak, tombolnya ada tapi ditolak saat
  // ditekan, dan itu membingungkan tanpa alasan.
  return accounts.some((account) => akunCocok(account, item, false));
}

// ---------------------------------------------------------------------------
// Kesiapan pemenuhan otomatis
// ---------------------------------------------------------------------------

export type AlasanManual =
  | "lokasi_khusus"
  | "stok_habis"
  | "pool_kosong"
  | "paket_hilang"
  | "fitur_mati";

export interface RencanaPemenuhan {
  /** Bisa dikerjakan sistem tanpa campur tangan pemilik. */
  otomatis: boolean;
  /** Akun yang akan diklaim (statis saja; null untuk rotating & perpanjangan). */
  accountId: string | null;
  alasan: AlasanManual | null;
}

export const ALASAN_MANUAL_TEKS: Record<AlasanManual, string> = {
  lokasi_khusus: "Customer memilih negara tertentu — proxy-nya perlu disiapkan manual di Webshare.",
  stok_habis: "Tidak ada akun tersedia yang cocok dengan paket ini.",
  pool_kosong: "Belum ada akun yang menyumbang ke pool rotating.",
  paket_hilang: "SKU pada invoice tidak ada lagi di katalog.",
  fitur_mati: "Pemenuhan otomatis sedang dimatikan (AUTO_FULFIL_ENABLED).",
};

/**
 * Bisakah invoice ini dipenuhi otomatis, dan dengan akun yang mana?
 *
 * Tiga jalur bisa berjalan sendiri:
 *   perpanjangan → hanya menggeser tanggal, tidak menyentuh pool akun
 *   rotating     → tidak mengklaim akun sama sekali
 *   statis RANDOM → akun mana pun yang cocok boleh dipakai
 *
 * Yang satu lagi tidak bisa, dan ini memang disengaja: paket statis dengan
 * pilihan negara tertentu (mis. 'US:6,KR:4') butuh konfigurasi manual di
 * Webshare. Memaksakannya otomatis berarti mengirim negara yang salah —
 * lebih baik berhenti di 'menunggu_verifikasi' dengan uang yang sudah
 * tercatat masuk, dan pemilik menyelesaikannya seperti biasa.
 */
export async function rencanakanPemenuhan(
  invoice: Invoice,
  aktif: boolean,
): Promise<RencanaPemenuhan> {
  if (!aktif) return { otomatis: false, accountId: null, alasan: "fitur_mati" };

  if (invoice.jenis === "perpanjangan") {
    return { otomatis: true, accountId: null, alasan: null };
  }

  const accounts = await db().listAccounts();

  if (invoice.produk === "rotating") {
    return poolRotatingSiap(accounts)
      ? { otomatis: true, accountId: null, alasan: null }
      : { otomatis: false, accountId: null, alasan: "pool_kosong" };
  }

  // Lokasi null = invoice lama (sebelum lokasi wajib). Diperlakukan seperti
  // permintaan khusus: lebih baik pemilik yang memutuskan negaranya.
  if (invoice.lokasi?.trim().toUpperCase() !== "RANDOM") {
    return { otomatis: false, accountId: null, alasan: "lokasi_khusus" };
  }

  const item = findItem(invoice.paket_sku);
  if (!item) return { otomatis: false, accountId: null, alasan: "paket_hilang" };

  const account = pilihAkun(accounts, item);
  return account
    ? { otomatis: true, accountId: account.id, alasan: null }
    : { otomatis: false, accountId: null, alasan: "stok_habis" };
}
