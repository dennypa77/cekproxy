"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "@/lib/zod";
import { normalizeClaimCode, CLAIM_CODE_PATTERN } from "@/lib/claim-code";
import { createCustomerSession, destroyCustomerSession, getCustomer } from "@/lib/customer-session";
import { db, DbError } from "@/lib/db";
import { checkoutEnabled } from "@/lib/env";
import { getClientIp } from "@/lib/ip";
import { parseLokasi } from "@/lib/locations";
import {
  hashPassword,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  verifyPassword,
  DUMMY_PASSWORD_HASH,
} from "@/lib/password";
import type { AdminActionState } from "@/lib/public-types";
import { findMetode } from "@/lib/payment";
import { hitCustomRateLimit, hitRateLimit } from "@/lib/rate-limit";
import {
  INVOICE_TTL_JAM,
  kabariDiscord,
  MAKS_INVOICE_AKTIF,
  paketUntukInvoice,
} from "@/lib/services/invoice";
import { mulaiPembayaranTripay } from "@/lib/services/pembayaran";
import { channelDariMetode, tripayAktif } from "@/lib/tripay";
import { normalizeWaNumber, WA_NUMBER_PATTERN } from "@/lib/wa-number";
import { BAHASA_BAWAAN, isBahasa, isiVar } from "@/lib/i18n";
import { kamusUntuk, type Kamus } from "@/lib/kamus";

// ---------------------------------------------------------------------------
// Helper (konvensi sama dengan app/admin/actions.ts)
// ---------------------------------------------------------------------------

const ok = (message: string, details?: string[]): AdminActionState => ({ ok: true, message, details });
const fail = (message: string, details?: string[]): AdminActionState => ({ ok: false, message, details });

function formObject(formData: FormData): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of formData.entries()) if (typeof value === "string") result[key] = value;
  return result;
}

/**
 * Kamus untuk permintaan ini, dari kolom tersembunyi "bahasa".
 *
 * Server action tidak bisa memanggil kamus(): lang() hanya hidup di komponen
 * server. Nilai yang tidak dikenal (atau formulir lama yang belum mengirim
 * kolomnya) jatuh ke bahasa bawaan — jadi yang terburuk terjadi cuma pesan
 * berbahasa Indonesia, bukan kegagalan.
 */
function kamusForm(formData: FormData): Kamus {
  const nilai = formData.get("bahasa");
  const kode = typeof nilai === "string" ? nilai : undefined;
  return kamusUntuk(isBahasa(kode) ? kode : BAHASA_BAWAAN);
}

/**
 * Pesan validasi pertama, diterjemahkan.
 *
 * Skema zod menyimpan KUNCI kamus berawalan "@", bukan kalimat jadi: skema
 * dibuat sekali saat modul dimuat, jadi tidak mungkin tahu bahasa siapa yang
 * akan memakainya. Pesan tanpa awalan "@" diteruskan apa adanya.
 */
function firstIssue(k: Kamus, error: z.ZodError): string {
  const pesan = error.issues[0]?.message;
  if (!pesan) return k.kesalahan.dataTidakValid;
  if (!pesan.startsWith("@")) return pesan;

  const kunci = pesan.slice(1) as keyof Kamus["kesalahan"];
  const teks = k.kesalahan[kunci] ?? pesan;
  return isiVar(teks, { min: PASSWORD_MIN_LENGTH, maks: PASSWORD_MAX_LENGTH });
}

function refreshAccount() {
  revalidatePath("/account", "layout");
}

async function clientIp(): Promise<string> {
  return getClientIp(await headers());
}

/** Tujuan redirect setelah masuk; hanya path internal yang diterima. */
function safeNext(raw: string | undefined): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return "/account";
  return raw;
}

const waSchema = z
  .string({ error: "@waWajib" })
  .trim()
  .transform(normalizeWaNumber)
  .refine((value) => WA_NUMBER_PATTERN.test(value), {
    error: "@waSalah",
  });

const passwordSchema = z
  .string({ error: "@passwordWajib" })
  .min(PASSWORD_MIN_LENGTH, { error: "@passwordPendek" })
  .max(PASSWORD_MAX_LENGTH, { error: "@passwordPanjang" });

const namaSchema = z
  .string({ error: "@namaWajib" })
  .trim()
  .min(2, { error: "@namaPendek" })
  .max(100, { error: "@namaPanjang" });

const registerSchema = z
  .object({
    wa_number: waSchema,
    nama: namaSchema,
    password: passwordSchema,
    password_konfirmasi: z.string({ error: "@konfirmasiWajib" }),
    next: z.string().optional(),
  })
  .refine((data) => data.password === data.password_konfirmasi, {
    error: "@konfirmasiTidakCocok",
    path: ["password_konfirmasi"],
  });

const loginSchema = z.object({
  wa_number: waSchema,
  password: z.string({ error: "@passwordWajib" }),
  next: z.string().optional(),
});

const claimSchema = z.object({
  kode: z
    .string({ error: "@kodeKlaimWajib" })
    .transform(normalizeClaimCode)
    .refine((value) => CLAIM_CODE_PATTERN.test(value), {
      error: "@kodeKlaimFormat",
    }),
});

// ---------------------------------------------------------------------------
// Daftar & masuk
// ---------------------------------------------------------------------------

export async function registerCustomerAction(formData: FormData): Promise<AdminActionState> {
  const k = kamusForm(formData);
  const ip = await clientIp();
  if (!(await hitRateLimit("customerRegister", ip))) return fail(k.kesalahan.terlaluSering);

  const parsed = registerSchema.safeParse(formObject(formData));
  if (!parsed.success) return fail(firstIssue(k, parsed.error));
  const { wa_number, nama, password } = parsed.data;

  const repo = db();
  try {
    if (await repo.getCustomerByWa(wa_number)) {
      return fail(k.kesalahan.waSudahTerdaftar);
    }
    const customer = await repo.createCustomer({
      wa_number,
      nama,
      password_hash: await hashPassword(password),
    });
    await createCustomerSession(customer);
  } catch (error) {
    if (error instanceof DbError && error.code === "DUPLICATE") {
      return fail(k.kesalahan.waSudahTerdaftarMasuk);
    }
    console.error("[akun] gagal mendaftar", error);
    return fail(k.kesalahan.daftarGagal);
  }

  refreshAccount();
  redirect(safeNext(parsed.data.next));
}

export async function loginCustomerAction(formData: FormData): Promise<AdminActionState> {
  const k = kamusForm(formData);
  const ip = await clientIp();
  if (!(await hitRateLimit("customerLogin", ip))) return fail(k.kesalahan.terlaluSering);

  const parsed = loginSchema.safeParse(formObject(formData));
  if (!parsed.success) return fail(firstIssue(k, parsed.error));
  const { wa_number, password } = parsed.data;

  const salah = fail(k.kesalahan.masukSalah);
  const repo = db();

  let customer;
  try {
    customer = await repo.getCustomerByWa(wa_number);
  } catch (error) {
    console.error("[akun] gagal membaca akun", error);
    return fail(k.kesalahan.serverSibuk);
  }

  // Nomor tak dikenal tetap menjalankan verifikasi agar lama responsnya sama.
  if (!customer) {
    await verifyPassword(password, DUMMY_PASSWORD_HASH);
    return salah;
  }
  // Batas kedua, per akun, supaya satu akun tidak bisa digempur dari banyak IP.
  if (!(await hitCustomRateLimit(`customer-login:${customer.id}`, 10, 900))) return fail(k.kesalahan.terlaluSering);
  if (customer.is_blocked) return fail(k.kesalahan.akunDinonaktifkan);
  if (!(await verifyPassword(password, customer.password_hash))) return salah;

  try {
    await repo.updateCustomer(customer.id, { last_login_at: new Date().toISOString() });
  } catch (error) {
    console.error("[akun] gagal mencatat login", error);
  }
  await createCustomerSession(customer);

  refreshAccount();
  redirect(safeNext(parsed.data.next));
}

export async function logoutCustomerAction(): Promise<void> {
  await destroyCustomerSession();
  redirect("/");
}

// ---------------------------------------------------------------------------
// Klaim pesanan
// ---------------------------------------------------------------------------

export async function claimOrderAction(formData: FormData): Promise<AdminActionState> {
  const k = kamusForm(formData);
  const customer = await getCustomer();
  if (!customer) return fail(k.kesalahan.sesiHabis);

  const ip = await clientIp();
  if (!(await hitRateLimit("claim", ip))) return fail(k.kesalahan.terlaluSering);
  if (!(await hitCustomRateLimit(`claim:${customer.id}`, 10, 3600))) return fail(k.kesalahan.terlaluSering);

  const parsed = claimSchema.safeParse(formObject(formData));
  if (!parsed.success) return fail(firstIssue(k, parsed.error));

  try {
    const order = await db().claimOrder(parsed.data.kode, customer.id);
    refreshAccount();
    return ok(isiVar(k.kesalahan.klaimBerhasil, { no: order.shopee_order_no }));
  } catch (error) {
    if (error instanceof DbError) {
      if (error.code === "CLAIM_CODE_INVALID") {
        return fail(k.kesalahan.kodeKlaimTidakDikenal);
      }
      if (error.code === "CLAIM_CODE_EXPIRED") {
        return fail(k.kesalahan.kodeKlaimKedaluwarsa);
      }
      if (error.code === "ALREADY_CLAIMED") {
        return fail(k.kesalahan.pesananSudahDiklaim);
      }
    }
    console.error("[akun] gagal klaim", error);
    return fail(k.kesalahan.klaimGagal);
  }
}

// ---------------------------------------------------------------------------
// Pengaturan akun
// ---------------------------------------------------------------------------

const changePasswordSchema = z
  .object({
    password_lama: z.string({ error: "@passwordLamaWajib" }),
    password_baru: passwordSchema,
    password_konfirmasi: z.string({ error: "@konfirmasiBaruWajib" }),
  })
  .refine((data) => data.password_baru === data.password_konfirmasi, {
    error: "@konfirmasiBaruTidakCocok",
    path: ["password_konfirmasi"],
  });

export async function changePasswordAction(formData: FormData): Promise<AdminActionState> {
  const k = kamusForm(formData);
  const customer = await getCustomer();
  if (!customer) return fail(k.kesalahan.sesiHabis);

  const parsed = changePasswordSchema.safeParse(formObject(formData));
  if (!parsed.success) return fail(firstIssue(k, parsed.error));

  if (!(await verifyPassword(parsed.data.password_lama, customer.password_hash))) {
    return fail(k.kesalahan.passwordLamaSalah);
  }

  try {
    const repo = db();
    await repo.updateCustomer(customer.id, {
      password_hash: await hashPassword(parsed.data.password_baru),
      // Menaikkan versi sesi membuat perangkat lain otomatis keluar.
      session_version: customer.session_version + 1,
    });
    const fresh = await repo.getCustomer(customer.id);
    if (fresh) await createCustomerSession(fresh);
  } catch (error) {
    console.error("[akun] gagal ganti password", error);
    return fail(k.kesalahan.gantiPasswordGagal);
  }

  refreshAccount();
  return ok(k.kesalahan.passwordBerhasil);
}

// ---------------------------------------------------------------------------
// Checkout: invoice pembayaran manual
// ---------------------------------------------------------------------------

const catatanSchema = z
  .string()
  .trim()
  .max(300, { error: "@catatanPanjang" })
  .optional()
  .transform((value) => (value ? value : null));

/**
 * Pagar kedua untuk checkout: halamannya memang 404 saat fitur dimatikan,
 * tapi server action tetap bisa dipanggil langsung, jadi setiap aksi ikut
 * diperiksa di sini.
 */
function checkoutMati(k: Kamus): AdminActionState | null {
  return checkoutEnabled() ? null : fail(k.kesalahan.checkoutMati);
}

const createInvoiceSchema = z.object({
  sku: z.string({ error: "@pilihPaket" }).trim().min(1, { error: "@pilihPaket" }),
  metode: z.string({ error: "@pilihMetode" }).trim().min(1, { error: "@pilihMetode" }),
  extend_order_id: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value ? value : null)),
  lokasi: z.string().trim().max(200).optional(),
  catatan: catatanSchema,
});

const invoiceNoSchema = z
  .string({ error: "@nomorInvoiceWajib" })
  .trim()
  .max(40, { error: "@nomorInvoiceSalah" });

/** Baca invoice milik customer yang sedang masuk, atau null. */
async function invoiceMilikSaya(invoiceNo: string, customerId: string) {
  return db().getInvoiceByNoForCustomer(invoiceNo, customerId);
}

export async function createInvoiceAction(formData: FormData): Promise<AdminActionState> {
  const k = kamusForm(formData);
  const mati = checkoutMati(k);
  if (mati) return mati;

  const customer = await getCustomer();
  if (!customer) return fail(k.kesalahan.sesiHabis);

  const ip = await clientIp();
  if (!(await hitRateLimit("invoice", ip))) return fail(k.kesalahan.terlaluSering);
  if (!(await hitCustomRateLimit(`invoice:${customer.id}`, 5, 3600))) return fail(k.kesalahan.terlaluSering);

  const parsed = createInvoiceSchema.safeParse(formObject(formData));
  if (!parsed.success) return fail(firstIssue(k, parsed.error));

  // Harga TIDAK diambil dari form — hanya SKU-nya yang dipercaya.
  const paket = await paketUntukInvoice(parsed.data.sku);
  if (!paket) return fail(k.kesalahan.paketHilang);

  // Metode yang tidak terkonfigurasi tidak bisa dipakai sama sekali. Dua
  // keluarga metode: manual (qris/bca/bri) dan gateway (tripay:<CHANNEL>).
  const channelTripay = channelDariMetode(parsed.data.metode);
  if (channelTripay) {
    if (!tripayAktif()) return fail(k.kesalahan.otomatisMati);
  } else if (!findMetode(parsed.data.metode)) {
    return fail(k.kesalahan.metodeTidakTersedia);
  }

  // Lokasi wajib untuk pembelian baru. Perpanjangan tidak: pesanannya sudah
  // ada beserta negaranya, jadi tidak ada yang perlu dipilih ulang.
  let lokasi: string | null = null;
  if (!parsed.data.extend_order_id) {
    const hasil = parseLokasi(parsed.data.lokasi, paket.produk === "rotating" ? 0 : paket.ip, paket.kategori);
    if (!hasil.ok) return fail(hasil.error);
    lokasi = hasil.teks;
  }

  let invoice;
  try {
    invoice = await db().createInvoice({
      customer_id: customer.id,
      jenis: parsed.data.extend_order_id ? "perpanjangan" : "baru",
      ...paket,
      lokasi,
      metode: parsed.data.metode,
      extend_order_id: parsed.data.extend_order_id,
      catatan: parsed.data.catatan,
      ttlJam: INVOICE_TTL_JAM,
      maksAktif: MAKS_INVOICE_AKTIF,
    });
  } catch (error) {
    if (error instanceof DbError) {
      if (error.code === "TOO_MANY_INVOICES") {
        return fail(isiVar(k.kesalahan.terlaluBanyakInvoice, { maks: MAKS_INVOICE_AKTIF }));
      }
      if (error.code === "ORDER_NOT_FOUND") return fail(k.kesalahan.pesananTidakDitemukan);
      if (error.code === "DUPLICATE") return fail(k.kesalahan.perpanjanganSudahAda);
      if (error.code === "AMOUNT_COLLISION") {
        return fail(k.kesalahan.nominalBentrok);
      }
    }
    console.error("[akun] gagal membuat invoice", error);
    return fail(k.kesalahan.invoiceGagal);
  }

  // Webhook tidak boleh menahan customer: dikirim setelah respons terkirim.
  after(() => kabariDiscord("invoice_baru", invoice, customer));

  refreshAccount();

  // Jalur gateway: langsung ke halaman bayar Tripay. Kalau gagal dibuka,
  // customer tetap sampai di halaman invoice — di sana ada tombol untuk
  // mencoba lagi, jadi invoice-nya tidak terbuang percuma.
  if (channelTripay) {
    const bayar = await mulaiPembayaranTripay(invoice, customer);
    if (bayar.ok) redirect(bayar.url);
  }

  redirect(`/account/invoice/${encodeURIComponent(invoice.invoice_no)}`);
}

/**
 * Buka (atau buka lagi) halaman bayar Tripay untuk invoice yang sudah ada.
 *
 * Dipakai tombol "Bayar sekarang" di halaman invoice: saat checkout tadi
 * gagal menghubungi gateway, dan saat customer menutup tab Tripay lalu
 * ingin kembali. Transaksinya tidak dibuat ulang — reference yang sudah
 * tersimpan dipakai lagi (lihat mulaiPembayaranTripay).
 */
export async function mulaiPembayaranAction(formData: FormData): Promise<AdminActionState> {
  const k = kamusForm(formData);
  const mati = checkoutMati(k);
  if (mati) return mati;

  const customer = await getCustomer();
  if (!customer) return fail(k.kesalahan.sesiHabis);

  const ip = await clientIp();
  if (!(await hitRateLimit("invoicePaid", ip))) return fail(k.kesalahan.terlaluSering);

  const parsed = z.object({ invoice_no: invoiceNoSchema }).safeParse(formObject(formData));
  if (!parsed.success) return fail(firstIssue(k, parsed.error));

  const invoice = await invoiceMilikSaya(parsed.data.invoice_no, customer.id);
  if (!invoice) return fail(k.kesalahan.invoiceTidakDitemukan);

  const bayar = await mulaiPembayaranTripay(invoice, customer);
  if (!bayar.ok) return fail(bayar.pesan);

  redirect(bayar.url);
}

export async function markInvoicePaidAction(formData: FormData): Promise<AdminActionState> {
  const k = kamusForm(formData);
  const mati = checkoutMati(k);
  if (mati) return mati;

  const customer = await getCustomer();
  if (!customer) return fail(k.kesalahan.sesiHabis);

  const ip = await clientIp();
  if (!(await hitRateLimit("invoicePaid", ip))) return fail(k.kesalahan.terlaluSering);

  const parsed = z
    .object({ invoice_no: invoiceNoSchema, catatan: catatanSchema })
    .safeParse(formObject(formData));
  if (!parsed.success) return fail(firstIssue(k, parsed.error));

  const invoice = await invoiceMilikSaya(parsed.data.invoice_no, customer.id);
  if (!invoice) return fail(k.kesalahan.invoiceTidakDitemukan);
  if (invoice.status === "kedaluwarsa") {
    return fail(k.kesalahan.invoiceKedaluwarsa);
  }

  try {
    const berubah = await db().markInvoicePaid(invoice.id, customer.id, parsed.data.catatan);
    // Klik kedua tidak mengirim ping kedua ke Discord.
    if (berubah) after(() => kabariDiscord("invoice_dibayar", { ...invoice, status: "menunggu_verifikasi" }, customer));
  } catch (error) {
    if (error instanceof DbError && error.code === "INVOICE_STATUS_INVALID") {
      return fail(k.kesalahan.invoiceTidakBisaDiubah);
    }
    console.error("[akun] gagal menandai invoice dibayar", error);
    return fail(k.kesalahan.konfirmasiGagal);
  }

  refreshAccount();
  revalidatePath(`/account/invoice/${invoice.invoice_no}`);
  return ok(k.kesalahan.konfirmasiDiterima);
}

export async function cancelInvoiceAction(formData: FormData): Promise<AdminActionState> {
  const k = kamusForm(formData);
  const mati = checkoutMati(k);
  if (mati) return mati;

  const customer = await getCustomer();
  if (!customer) return fail(k.kesalahan.sesiHabis);

  const parsed = z.object({ invoice_no: invoiceNoSchema }).safeParse(formObject(formData));
  if (!parsed.success) return fail(firstIssue(k, parsed.error));

  const invoice = await invoiceMilikSaya(parsed.data.invoice_no, customer.id);
  if (!invoice) return fail(k.kesalahan.invoiceTidakDitemukan);

  try {
    await db().cancelInvoice(invoice.id, customer.id);
  } catch (error) {
    if (error instanceof DbError && error.code === "INVOICE_STATUS_INVALID") {
      return fail(k.kesalahan.invoiceTidakBisaDibatalkan);
    }
    console.error("[akun] gagal membatalkan invoice", error);
    return fail(k.kesalahan.batalGagal);
  }

  refreshAccount();
  revalidatePath(`/account/invoice/${invoice.invoice_no}`);
  return ok(k.kesalahan.invoiceDibatalkan);
}
