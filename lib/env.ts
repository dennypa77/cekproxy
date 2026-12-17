import "server-only";

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

/** Saat development, tampilkan penyebab error konfigurasi agar mudah diperbaiki. Di produksi selalu null. */
export function devConfigHint(error: unknown): string | null {
  if (isProduction() || !(error instanceof ConfigError)) return null;
  return `[Mode development] ${error.message} Buat file .env.local (lihat .env.example) lalu jalankan ulang npm run dev.`;
}

/**
 * Checkout mandiri (katalog + invoice + pembayaran manual).
 *
 * Mati secara bawaan. Dinyalakan hanya setelah migrasi 0005 dijalankan di
 * Supabase — selama mati, halaman invoice tidak ada dan tombol pesan kembali
 * mengarah ke WhatsApp, jadi tidak ada kode yang menyentuh tabel invoices.
 * Mengubah nilainya perlu deploy ulang (halaman harga dirender saat build).
 */
export function checkoutEnabled(): boolean {
  return process.env.CHECKOUT_ENABLED?.trim().toLowerCase() === "true";
}

export function isTestMode(): boolean {
  return process.env.WEBSHARE_TEST_MODE?.trim().toLowerCase() === "true";
}

export function isProduction(): boolean {
  return process.env.NODE_ENV === "production";
}

export function getRotatingGatewayConfig() {
  const secret = process.env.ROTATING_GATEWAY_SECRET?.trim();
  const endpoint = process.env.ROTATING_GATEWAY_URL?.trim();
  if (!secret || secret.length < 32 || !endpoint) return null;
  try {
    const url = new URL(endpoint);
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    if (url.protocol !== "https:" && !(local && url.protocol === "http:")) return null;
    if (url.username || url.password || url.pathname !== "/" || url.search || url.hash || url.hostname.includes(":")) {
      return null;
    }
    const scheme: "https" | "http" = url.protocol === "https:" ? "https" : "http";
    const port = Number(url.port || (scheme === "https" ? 443 : 80));
    if (port < 1) return null;
    return { secret, host: url.hostname, port, scheme };
  } catch {
    return null;
  }
}

export function getSupabaseConfig(): { url: string; serviceRoleKey: string } | null {
  const url = process.env.SUPABASE_URL?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  return url && serviceRoleKey ? { url, serviceRoleKey } : null;
}

export function getAdminPassword(): string | null {
  const value = process.env.ADMIN_PASSWORD;
  return value && value.length > 0 ? value : null;
}

const DEV_SESSION_SECRET = "dev-only-insecure-session-secret-do-not-use-in-prod";

export function getSessionSecret(): string {
  const value = process.env.SESSION_SECRET?.trim();
  if (value && value.length >= 32) return value;
  if (!isProduction()) return DEV_SESSION_SECRET;
  throw new ConfigError("SESSION_SECRET belum di-set atau kurang dari 32 karakter.");
}

/**
 * Tanggal (YYYY-MM-DD, WIB) mulai PESANAN BARU wajib dibuka lewat akun.
 *
 * Pembandingnya tanggal pesanan dibuat, bukan tanggal hari ini: pesanan yang
 * dibuat sebelum tanggal ini selamanya bisa dibuka cukup dengan nomornya,
 * jadi customer lama tidak pernah kehilangan akses. Kosong = belum berlaku
 * untuk siapa pun.
 */
export function customerLoginRequiredFrom(): string | null {
  const value = process.env.CUSTOMER_LOGIN_REQUIRED_FROM?.trim();
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

/** Webhook Discord untuk notifikasi invoice. Null = notifikasi mati. */
export function getDiscordWebhookUrl(): string | null {
  const value = process.env.DISCORD_WEBHOOK_URL?.trim();
  return value && /^https:\/\/discord(app)?\.com\/api\/webhooks\//.test(value) ? value : null;
}

/** ID Discord pemilik, untuk mention saat ada pembayaran masuk. */
export function getDiscordMentionId(): string | null {
  const value = process.env.DISCORD_MENTION_ID?.trim();
  return value && /^\d{17,20}$/.test(value) ? value : null;
}

// ---------------------------------------------------------------------------
// Tripay — payment gateway (pembayaran otomatis)
// ---------------------------------------------------------------------------

export interface TripayConfig {
  apiKey: string;
  privateKey: string;
  merchantCode: string;
  /** true = sandbox Tripay (uang tidak benar-benar berpindah). */
  sandbox: boolean;
}

/**
 * Konfigurasi Tripay, atau null kalau belum lengkap.
 *
 * Null mematikan gateway secara total: channel tidak diambil, metode
 * 'tripay:*' ditolak validasi, dan route callback mengembalikan 404 —
 * jadi checkout kembali sepenuhnya manual tanpa perlu flag terpisah.
 *
 * Ketiganya wajib: API key tanpa private key berarti signature callback
 * tidak bisa diverifikasi, dan menerima callback yang tidak diverifikasi
 * sama saja membiarkan siapa pun menandai invoice lunas.
 */
export function getTripayConfig(): TripayConfig | null {
  const apiKey = process.env.TRIPAY_API_KEY?.trim();
  const privateKey = process.env.TRIPAY_PRIVATE_KEY?.trim();
  const merchantCode = process.env.TRIPAY_MERCHANT_CODE?.trim();
  if (!apiKey || !privateKey || !merchantCode) return null;

  return {
    apiKey,
    privateKey,
    merchantCode,
    sandbox: process.env.TRIPAY_MODE?.trim().toLowerCase() !== "production",
  };
}

/**
 * Pemenuhan pesanan otomatis setelah pembayaran gateway terkonfirmasi.
 *
 * Mati secara bawaan. Selama mati, pembayaran Tripay tetap tercatat lunas
 * dan memicu notifikasi, tapi pesanannya tetap dibuat pemilik lewat panel
 * admin — berguna untuk beberapa transaksi pertama, supaya hasil pencocokan
 * akun bisa diperiksa dulu sebelum dilepas berjalan sendiri.
 */
export function autoFulfilEnabled(): boolean {
  return process.env.AUTO_FULFIL_ENABLED?.trim().toLowerCase() === "true";
}
