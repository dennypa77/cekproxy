import "server-only";
import { db, type Invoice } from "../db";
import { findItem } from "../pricing";
import { pilihAkun } from "../stok-match";
import { getRotatingPool } from "./rotating";

/*
 * Kesiapan stok untuk pemenuhan otomatis.
 *
 * Ini SENGAJA bukan gerbang penjualan. Pernah dibuat begitu, dan itu salah:
 * akun Webshare dibeli setelah ada pesanan, bukan distok di muka, jadi
 * "tidak ada akun cocok" bukan berarti tidak bisa melayani — dan customer
 * yang ditolak di checkout adalah penjualan yang hilang percuma.
 *
 * Yang dijawab berkas ini cuma satu: bisakah pesanan ini dibuat SEKARANG
 * tanpa menunggu pemilik? Kalau tidak, invoicenya berhenti di
 * 'menunggu_verifikasi' dengan pembayaran tercatat dan pemilik dikabari —
 * bukan pembeliannya yang dibatalkan.
 */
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
  pool_kosong: "Belum ada proxy yang memenuhi syarat pool rotating.",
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

  if (invoice.produk === "rotating") {
    const pool = await getRotatingPool();
    return pool.proxies.length > 0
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

  const account = pilihAkun(await db().listAccounts(), item);
  return account
    ? { otomatis: true, accountId: account.id, alasan: null }
    : { otomatis: false, accountId: null, alasan: "stok_habis" };
}
