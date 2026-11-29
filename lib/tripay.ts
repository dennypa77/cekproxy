import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { getTripayConfig, type TripayConfig } from "./env";
import { siteHost, siteUrl } from "./site";

/*
 * Klien Tripay (payment gateway). Referensi: https://tripay.co.id/developer
 *
 * - Header: Authorization: Bearer <API_KEY>
 * - Signature transaksi : HMAC-SHA256(merchantCode + merchantRef + amount, privateKey)
 * - Signature callback  : HMAC-SHA256(<body mentah>, privateKey) di header X-Callback-Signature
 *
 * Seluruh modul mati total kalau env Tripay belum lengkap (lihat
 * getTripayConfig) — tidak ada permintaan jaringan, dan metode 'tripay:*'
 * ditolak lebih awal oleh validasi checkout.
 */

const TIMEOUT_MS = 10_000;

function baseUrl(config: TripayConfig): string {
  return config.sandbox ? "https://tripay.co.id/api-sandbox" : "https://tripay.co.id/api";
}

export class TripayError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "TripayError";
  }
}

/** Gateway siap dipakai? */
export function tripayAktif(): boolean {
  return getTripayConfig() !== null;
}

// ---------------------------------------------------------------------------
// Channel pembayaran
// ---------------------------------------------------------------------------

export interface ChannelTripay {
  /** Kode channel Tripay, mis. QRIS atau BRIVA. */
  kode: string;
  nama: string;
  /** Logo dari CDN Tripay. */
  ikon: string | null;
  /**
   * Biaya channel sebagai flat + persen, bukan satu angka jadi.
   *
   * Sengaja belum dihitung: nominalnya baru diketahui setelah customer
   * memilih paket, dan paketnya berganti-ganti di layar yang sama. Dengan
   * dua komponen ini, halaman beli bisa menampilkan total yang benar
   * seketika tiap kali pilihan paketnya berubah.
   */
  biayaFlat: number;
  biayaPersen: number;
  minimal: number;
  maksimal: number;
}

/** Biaya channel untuk nominal tertentu, dibulatkan ke atas ke rupiah penuh. */
export function biayaChannel(channel: Pick<ChannelTripay, "biayaFlat" | "biayaPersen">, nominal: number): number {
  return Math.ceil(channel.biayaFlat + (nominal * channel.biayaPersen) / 100);
}

/** Channel ini menerima nominal segitu? */
export function channelMenerima(channel: Pick<ChannelTripay, "minimal" | "maksimal">, nominal: number): boolean {
  return (channel.minimal === 0 || nominal >= channel.minimal) && (channel.maksimal === 0 || nominal <= channel.maksimal);
}

interface ChannelMentah {
  code?: unknown;
  name?: unknown;
  icon_url?: unknown;
  active?: unknown;
  total_fee?: { flat?: unknown; percent?: unknown } | null;
  minimum_amount?: unknown;
  maximum_amount?: unknown;
}

function angka(nilai: unknown): number {
  const n = typeof nilai === "string" ? Number(nilai) : nilai;
  return typeof n === "number" && Number.isFinite(n) ? n : 0;
}

async function minta<T>(config: TripayConfig, path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${baseUrl(config)}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "content-type": "application/json",
        ...(init?.headers ?? {}),
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (error) {
    throw new TripayError(`Tidak bisa menghubungi Tripay: ${String(error)}`);
  }

  const teks = await response.text();
  let json: unknown;
  try {
    json = JSON.parse(teks);
  } catch {
    throw new TripayError(`Balasan Tripay bukan JSON (status ${response.status})`, response.status);
  }

  const body = json as { success?: boolean; message?: unknown; data?: unknown };
  if (!response.ok || body.success === false) {
    const pesan = typeof body.message === "string" ? body.message : `status ${response.status}`;
    throw new TripayError(pesan, response.status);
  }
  return body.data as T;
}

/**
 * Channel yang aktif di dashboard Tripay.
 *
 * Daftarnya memang diambil dari API, bukan dikeraskan di kode: pemilik bisa
 * menyalakan atau mematikan channel di dashboard Tripay tanpa perlu deploy.
 *
 * Tidak pernah melempar — gateway yang sedang bermasalah tidak boleh
 * membuat halaman beli ikut gagal; yang terjadi hanya pilihan Tripay-nya
 * menghilang dan checkout manual tetap jalan seperti biasa.
 */
export async function daftarChannel(): Promise<ChannelTripay[]> {
  const config = getTripayConfig();
  if (!config) return [];

  let data: ChannelMentah[];
  try {
    data = await minta<ChannelMentah[]>(config, "/merchant/payment-channel");
  } catch (error) {
    console.error("[tripay] gagal mengambil daftar channel", error);
    return [];
  }
  if (!Array.isArray(data)) return [];

  return data
    .filter((c) => c.active !== false && typeof c.code === "string" && typeof c.name === "string")
    .map((c) => ({
      kode: String(c.code).toUpperCase(),
      nama: String(c.name),
      ikon: typeof c.icon_url === "string" ? c.icon_url : null,
      biayaFlat: angka(c.total_fee?.flat),
      biayaPersen: angka(c.total_fee?.percent),
      minimal: angka(c.minimum_amount),
      maksimal: angka(c.maximum_amount),
    }))
    .filter((c) => /^[A-Z0-9_]{2,30}$/.test(c.kode))
    .sort((a, b) => a.biayaFlat - b.biayaFlat || a.nama.localeCompare(b.nama));
}

/** Channel yang bisa dipakai untuk nominal ini, lengkap dengan biayanya. */
export async function channelUntuk(nominal: number): Promise<(ChannelTripay & { biaya: number })[]> {
  const semua = await daftarChannel();
  return semua
    .filter((c) => channelMenerima(c, nominal))
    .map((c) => ({ ...c, biaya: biayaChannel(c, nominal) }));
}

// ---------------------------------------------------------------------------
// Membuat transaksi
// ---------------------------------------------------------------------------

export interface TransaksiTripay {
  reference: string;
  checkoutUrl: string;
  /** Nominal akhir yang harus dibayar customer (harga + biaya channel). */
  totalDibayar: number;
}

export interface PermintaanTransaksi {
  channel: string;
  /** Nomor invoice kita — ini yang dikirim balik Tripay di callback. */
  merchantRef: string;
  /** Nominal pokok, sebelum biaya channel. */
  nominal: number;
  namaCustomer: string;
  namaPaket: string;
  /** Batas waktu bayar (epoch detik). */
  expiredTime: number;
  /** Ke mana customer dikembalikan setelah bayar. */
  returnPath: string;
}

function signature(config: TripayConfig, merchantRef: string, nominal: number): string {
  return createHmac("sha256", config.privateKey)
    .update(`${config.merchantCode}${merchantRef}${nominal}`)
    .digest("hex");
}

/**
 * Email yang dikirim ke Tripay sengaja alamat semu berbasis nomor invoice.
 *
 * Customer kita mendaftar dengan nomor WhatsApp, bukan email, jadi tidak ada
 * email asli untuk dikirim — dan alamat pemilik tidak boleh dipakai di sini.
 */
function emailSemu(merchantRef: string): string {
  return `${merchantRef.toLowerCase()}@${siteHost()}`;
}

export async function buatTransaksi(input: PermintaanTransaksi): Promise<TransaksiTripay> {
  const config = getTripayConfig();
  if (!config) throw new TripayError("Tripay belum dikonfigurasi.");

  const data = await minta<{
    reference?: unknown;
    checkout_url?: unknown;
    amount?: unknown;
  }>(config, "/transaction/create", {
    method: "POST",
    body: JSON.stringify({
      method: input.channel,
      merchant_ref: input.merchantRef,
      amount: input.nominal,
      customer_name: input.namaCustomer,
      customer_email: emailSemu(input.merchantRef),
      order_items: [
        {
          sku: input.merchantRef,
          name: input.namaPaket,
          price: input.nominal,
          quantity: 1,
        },
      ],
      return_url: `${siteUrl()}${input.returnPath}`,
      expired_time: input.expiredTime,
      signature: signature(config, input.merchantRef, input.nominal),
    }),
  });

  const reference = typeof data?.reference === "string" ? data.reference : null;
  const checkoutUrl = typeof data?.checkout_url === "string" ? data.checkout_url : null;
  if (!reference || !checkoutUrl) {
    throw new TripayError("Balasan Tripay tidak memuat reference / checkout_url.");
  }

  return { reference, checkoutUrl, totalDibayar: angka(data?.amount) || input.nominal };
}

// ---------------------------------------------------------------------------
// Callback
// ---------------------------------------------------------------------------

/**
 * Cocokkan X-Callback-Signature dengan body MENTAH.
 *
 * Harus body mentah, bukan hasil JSON.parse lalu stringify ulang: urutan
 * kunci dan spasi ikut menentukan hash, jadi body yang sudah diolah hampir
 * pasti menghasilkan signature berbeda walau isinya sama.
 *
 * Pembandingnya timingSafeEqual supaya signature tidak bisa ditebak
 * sedikit demi sedikit lewat selisih waktu balasan.
 */
export function verifikasiCallback(bodyMentah: string, signatureHeader: string | null): boolean {
  const config = getTripayConfig();
  if (!config || !signatureHeader) return false;

  const diharapkan = createHmac("sha256", config.privateKey).update(bodyMentah).digest("hex");
  const a = Buffer.from(diharapkan, "utf8");
  const b = Buffer.from(signatureHeader.trim().toLowerCase(), "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

export interface IsiCallback {
  reference: string;
  merchantRef: string;
  status: string;
  totalAmount: number;
}

/** Baca isi callback seperlunya; bentuk yang tidak dikenal menghasilkan null. */
export function bacaCallback(json: unknown): IsiCallback | null {
  if (typeof json !== "object" || json === null) return null;
  const body = json as Record<string, unknown>;
  const reference = body.reference;
  const merchantRef = body.merchant_ref;
  const status = body.status;
  if (typeof reference !== "string" || typeof merchantRef !== "string" || typeof status !== "string") {
    return null;
  }
  return {
    reference,
    merchantRef,
    status: status.toUpperCase(),
    totalAmount: angka(body.total_amount ?? body.amount_received ?? body.amount),
  };
}

/** Kode metode internal untuk channel Tripay. */
export function metodeTripay(channel: string): string {
  return `tripay:${channel.toUpperCase()}`;
}

/** Channel dari kode metode internal, atau null kalau bukan metode Tripay. */
export function channelDariMetode(metode: string): string | null {
  const cocok = /^tripay:([A-Z0-9_]{2,30})$/.exec(metode.trim());
  return cocok ? cocok[1] : null;
}
