import "server-only";
import { db, type Customer, type Invoice } from "../db";
import { sisaWaktuBayar } from "./invoice";
import { buatTransaksi, channelDariMetode, tripayAktif } from "../tripay";

/*
 * Membuka halaman bayar Tripay untuk sebuah invoice.
 *
 * Dipisahkan dari aksi pembuatan invoice supaya bisa diulang: kalau Tripay
 * sedang bermasalah saat checkout, invoice-nya tetap lahir dan customer bisa
 * menekan "Bayar sekarang" lagi dari halaman invoice — jauh lebih baik
 * daripada kehilangan invoice-nya dan harus memilih paket dari awal.
 */

export type HasilPembayaran =
  | { ok: true; url: string }
  | { ok: false; pesan: string };

/** Invoice ini dibayar lewat gateway? */
export function lewatGateway(invoice: Invoice): boolean {
  return channelDariMetode(invoice.metode) !== null;
}

export async function mulaiPembayaranTripay(
  invoice: Invoice,
  customer: Customer | null,
): Promise<HasilPembayaran> {
  // Sudah pernah dibuat — pakai yang itu. Membuat transaksi kedua untuk
  // invoice yang sama berarti dua tagihan hidup berdampingan, dan customer
  // bisa membayar yang salah.
  if (invoice.tripay_checkout_url) return { ok: true, url: invoice.tripay_checkout_url };

  const channel = channelDariMetode(invoice.metode);
  if (!channel) return { ok: false, pesan: "Invoice ini dibayar manual, bukan lewat gateway." };
  if (!tripayAktif()) return { ok: false, pesan: "Pembayaran otomatis sedang tidak tersedia." };
  if (invoice.status !== "menunggu_bayar") {
    return { ok: false, pesan: "Invoice ini sudah tidak menunggu pembayaran." };
  }

  const sisa = sisaWaktuBayar(invoice);
  if (sisa <= 0) return { ok: false, pesan: "Invoice ini sudah kedaluwarsa. Silakan buat pesanan baru." };

  let transaksi;
  try {
    transaksi = await buatTransaksi({
      channel,
      merchantRef: invoice.invoice_no,
      // Memakai total_rp, bukan harga_rp: nominal unik 3 digitnya memang
      // tidak diperlukan gateway, tapi menyamakan angka di semua tempat
      // membuat invoice, dashboard Tripay dan mutasi tetap mudah dicocokkan.
      nominal: invoice.total_rp,
      namaCustomer: customer?.nama ?? "Customer",
      namaPaket: invoice.paket_nama,
      expiredTime: Math.floor(Date.now() / 1000) + sisa,
      returnPath: `/account/invoice/${encodeURIComponent(invoice.invoice_no)}`,
    });
  } catch (error) {
    console.error("[pembayaran] gagal membuat transaksi tripay", invoice.invoice_no, error);
    return { ok: false, pesan: "Gagal membuka halaman pembayaran. Silakan coba lagi sebentar lagi." };
  }

  // Gagal menyimpan berarti invoice sudah berubah status di sela-sela proses
  // (dibatalkan, atau transaksi lain lebih dulu tersimpan). Jangan kirim
  // customer ke halaman bayar yang tidak lagi sah.
  const tersimpan = await db().setInvoiceTripay(invoice.id, transaksi.reference, transaksi.checkoutUrl);
  if (!tersimpan) {
    const terbaru = await db().getInvoice(invoice.id);
    if (terbaru?.tripay_checkout_url) return { ok: true, url: terbaru.tripay_checkout_url };
    return { ok: false, pesan: "Invoice ini sudah tidak menunggu pembayaran." };
  }

  return { ok: true, url: transaksi.checkoutUrl };
}
