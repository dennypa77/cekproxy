import "server-only";
import { db, DbError, type Customer, type Invoice } from "../db";
import { notifyPemenuhan } from "../discord";
import { autoFulfilEnabled } from "../env";
import { ALASAN_MANUAL_TEKS, rencanakanPemenuhan } from "./stok";
import { ringkasUntukDiscord } from "./invoice";

/*
 * Pemenuhan pesanan setelah pembayaran terkonfirmasi gateway.
 *
 * Ini satu-satunya tempat pesanan lahir tanpa campur tangan manusia, jadi
 * aturannya ketat: apa pun yang tidak bisa dipastikan benar ditinggalkan
 * untuk pemilik, bukan ditebak. Invoice yang gagal dipenuhi otomatis TIDAK
 * dianggap gagal bayar — statusnya tetap 'menunggu_verifikasi' dengan
 * tripay_paid_at terisi, jadi uangnya tercatat dan pesanannya tinggal
 * diselesaikan lewat panel admin seperti biasa.
 */

/** Kuota ganti IP untuk pesanan statis yang dibuat otomatis. */
export const KUOTA_REPLACE_OTOMATIS = 10;

const CATATAN_OTOMATIS = "Diproses otomatis setelah pembayaran terkonfirmasi.";

export type HasilPemenuhan =
  | { otomatis: true; orderNo: string }
  | { otomatis: false; alasan: string };

function tanggalBerakhir(hari: number): string {
  const akhir = new Date(Date.now() + hari * 86_400_000);
  return akhir.toISOString();
}

/**
 * Kerjakan pemenuhan, lalu kabari Discord apa pun hasilnya.
 *
 * Tidak pernah melempar: dipanggil dari route callback gateway, dan
 * membalas error ke Tripay akan membuat mereka mengirim ulang callback
 * untuk pembayaran yang sebenarnya sudah tercatat lunas dengan selamat.
 */
export async function penuhiSetelahBayar(
  invoice: Invoice,
  customer: Customer | null,
): Promise<HasilPemenuhan> {
  const hasil = await kerjakan(invoice);

  try {
    await notifyPemenuhan(ringkasUntukDiscord(invoice, customer), hasil);
  } catch (error) {
    console.error("[pemenuhan] notifikasi gagal", error);
  }

  return hasil;
}

async function kerjakan(invoice: Invoice): Promise<HasilPemenuhan> {
  // Sudah pernah diproses (callback ganda, atau pemilik lebih cepat
  // menyetujuinya lewat panel). Bukan kesalahan — tidak ada yang perlu
  // dikerjakan lagi.
  if (invoice.status === "disetujui") {
    return { otomatis: true, orderNo: invoice.order_id ?? "(sudah diproses)" };
  }

  let rencana;
  try {
    rencana = await rencanakanPemenuhan(invoice, autoFulfilEnabled());
  } catch (error) {
    console.error("[pemenuhan] gagal menyusun rencana", error);
    return { otomatis: false, alasan: "Gagal memeriksa stok. Perlu diproses manual." };
  }

  if (!rencana.otomatis) {
    return { otomatis: false, alasan: ALASAN_MANUAL_TEKS[rencana.alasan ?? "stok_habis"] };
  }

  try {
    const order = await db().approveInvoice(
      invoice.id,
      rencana.accountId,
      tanggalBerakhir(invoice.masa_aktif_hari),
      KUOTA_REPLACE_OTOMATIS,
      CATATAN_OTOMATIS,
    );
    return { otomatis: true, orderNo: order.shopee_order_no };
  } catch (error) {
    // Lomba dengan pemilik yang menyetujui manual di saat bersamaan, atau
    // akun keburu diklaim pesanan lain. Keduanya aman: approve_invoice satu
    // transaksi, jadi tidak ada pesanan setengah jadi yang tertinggal.
    if (error instanceof DbError) {
      if (error.code === "INVOICE_STATUS_INVALID") {
        return { otomatis: false, alasan: "Invoice sudah diproses dari tempat lain." };
      }
      if (error.code === "ACCOUNT_NOT_AVAILABLE") {
        return { otomatis: false, alasan: ALASAN_MANUAL_TEKS.stok_habis };
      }
    }
    console.error("[pemenuhan] approve gagal", error);
    return { otomatis: false, alasan: "Sistem gagal membuat pesanan. Perlu diproses manual." };
  }
}
