import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AccountShell } from "@/components/customer/account/AccountShell";
import { BuyCatalog, type PaketRow } from "@/components/customer/BuyCatalog";
import { Badge, buttonClass } from "@/components/ui";
import { getCustomer } from "@/lib/customer-session";
import { checkoutEnabled } from "@/lib/env";
import { formatDate } from "@/lib/format";
import { jalur } from "@/lib/i18n";
import { bahasaSekarang, kamus, type Kamus } from "@/lib/kamus";
import { INVOICE_AKTIF, INVOICE_BADGE, labelInvoice } from "@/lib/invoice-status";
import { db } from "@/lib/db";
import { metodeBayar } from "@/lib/payment";
import {
  labelBandwidth,
  labelDurasi,
  MASA_AKTIF_HARI,
  PAKET_ROTATING,
  rupiah,
  SEMUA_PAKET,
  usd,
  usdPerHari,
  usdPerIp,
} from "@/lib/pricing";
import { listPerpanjang, sapuInvoiceKedaluwarsa } from "@/lib/services/invoice";
import { stokUntuk, type StokKatalog } from "@/lib/services/stok";
import { daftarChannel, metodeTripay } from "@/lib/tripay";

export const dynamic = "force-dynamic";


function barisPaket(k: Kamus, stok: StokKatalog): PaketRow[] {
  return [
  ...SEMUA_PAKET.map((paket) => ({
    sku: paket.sku,
    kategoriId: paket.kategoriId,
    kategoriNama: paket.kategoriNama,
    grupLabel: paket.grupLabel,
    rotating: false,
    ip: paket.ip,
    bandwidthLabel: labelBandwidth(paket.bandwidthGb),
    hargaLabel: rupiah(paket.hargaRp),
    usdLabel: usd(paket.hargaRp),
    perIpLabel: `${usdPerIp(paket)} / IP`,
    durasiLabel: labelDurasi(MASA_AKTIF_HARI),
    populer: Boolean(paket.populer),
    hargaRp: paket.hargaRp,
    habis: !stok.tersedia.has(paket.sku),
  })),
  ...PAKET_ROTATING.map((paket) => ({
    sku: paket.sku,
    kategoriId: paket.kategoriId,
    kategoriNama: paket.kategoriNama,
    grupLabel: "Rotating",
    rotating: true,
    // Pool gabungan: tidak ada jumlah IP maupun kuota GB untuk ditampilkan.
    ip: 0,
    bandwidthLabel: k.harga.poolBersama,
    hargaLabel: rupiah(paket.hargaRp),
    usdLabel: usd(paket.hargaRp),
    perIpLabel: `${usdPerHari(paket)} / ${k.harga.kolom.perHari.toLowerCase()}`,
    durasiLabel: labelDurasi(paket.hari),
    populer: Boolean(paket.populer),
    hargaRp: paket.hargaRp,
    // Pool rotating tidak mengklaim akun, jadi "stok"-nya cuma soal apakah
    // ada akun yang menyumbang ke pool sama sekali.
    habis: !stok.rotatingSiap,
  })),
  ];
}

export default async function BeliPage({ searchParams }: { searchParams: Promise<{ sku?: string }> }) {
  // Checkout masih dimatikan → halaman ini memang tidak ada.
  if (!checkoutEnabled()) notFound();
  const k = await kamus();
  const bahasa = await bahasaSekarang();

  // sku dibaca lebih dulu supaya ikut terbawa kalau pengunjung belum punya akun.
  const { sku } = await searchParams;
  const customer = await getCustomer();
  if (!customer) {
    // Pembeli yang menekan "Buy" dari daftar harga hampir selalu orang baru,
    // jadi diarahkan ke pendaftaran — halaman itu sendiri menyediakan tautan
    // "Log in here" bagi yang ternyata sudah punya akun.
    const tujuan = jalur(bahasa, sku ? `/account/buy?sku=${encodeURIComponent(sku)}` : "/account/buy");
    redirect(`${jalur(bahasa, "/account/register")}?next=${encodeURIComponent(tujuan)}`);
  }

  // Tidak ada cron: invoice lewat tempo disapu sambil lalu, maksimal sekali semenit.
  await sapuInvoiceKedaluwarsa();

  // Daftar channel Tripay diambil barengan, dan tidak pernah menggagalkan
  // halaman: kalau gateway bermasalah, pilihan otomatisnya saja yang hilang
  // dan checkout manual tetap berjalan seperti biasa.
  const [perpanjang, invoices, stok, channel] = await Promise.all([
    listPerpanjang(customer.id),
    db().listInvoicesByCustomer(customer.id),
    stokUntuk([...SEMUA_PAKET.map((p) => p.sku), ...PAKET_ROTATING.map((p) => p.sku)]),
    daftarChannel(),
  ]);

  const aktif = invoices.filter((invoice) => INVOICE_AKTIF.includes(invoice.status));

  return (
    <AccountShell
      nama={customer.nama}
      eyebrow={k.beli.eyebrow}
      judul={k.beli.judul}
      aksen={k.beli.aksen}
      action={
        <Link href={jalur(bahasa, "/account")} className={buttonClass("secondary", "sm")}>
          {k.beli.kembaliKePesanan}
        </Link>
      }
    >
      <p className="text-sm text-muted">{k.beli.ringkas}</p>

      {aktif.length > 0 && (
        <div className="rounded-3xl border-2 border-brand/50 bg-surface-2 p-5">
          <p className="text-xs font-bold tracking-wider text-muted uppercase">{k.beli.invoiceBerjalan}</p>
          <ul className="mt-3 divide-y divide-line">
            {aktif.map((invoice) => (
              <li key={invoice.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                <span className="min-w-0">
                  <span className="font-mono text-sm font-bold text-ink">{invoice.invoice_no}</span>
                  <span className="ml-2 align-middle">
                    <Badge tone={INVOICE_BADGE[invoice.status].tone}>{labelInvoice(k, invoice.status)}</Badge>
                  </span>
                  <span className="block text-xs text-muted">
                    {invoice.paket_nama} · {rupiah(invoice.total_rp)} · created {formatDate(invoice.created_at)}
                  </span>
                </span>
                <Link
                  href={`/account/invoice/${encodeURIComponent(invoice.invoice_no)}`}
                  className={buttonClass("secondary", "sm")}
                >
                  Open →
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      <BuyCatalog
        paket={barisPaket(k, stok)}
        metode={[
          ...channel.map((c) => ({
            kode: metodeTripay(c.kode),
            nama: c.nama,
            gateway: true,
            biayaFlat: c.biayaFlat,
            biayaPersen: c.biayaPersen,
            minimal: c.minimal,
            maksimal: c.maksimal,
          })),
          ...metodeBayar().map((m) => ({
            kode: m.kode,
            nama: m.nama,
            gateway: false,
            biayaFlat: 0,
            biayaPersen: 0,
            minimal: 0,
            maksimal: 0,
          })),
        ]}
        perpanjang={perpanjang.map((item) => ({
          orderId: item.orderId,
          orderNo: item.orderNo,
          expiresLabel: formatDate(item.expiresAt),
          rotating: item.rotating,
          skuTebakan: item.skuTebakan,
          invoiceBerjalan: item.invoiceBerjalan,
        }))}
        skuAwal={sku ?? null}
      />
    </AccountShell>
  );
}

export async function generateMetadata(): Promise<Metadata> {
  const k = await kamus();
  return { title: k.beli.meta };
}
