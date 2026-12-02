import { isIPv4 } from "node:net";
import { z } from "./zod";

/**
 * IP client dari header request.
 *
 * Dua hal bergantung pada ini, dan keduanya rusak kalau nilainya salah:
 * rate limit per IP (penyerang tinggal mengarang IP untuk lolos) dan isian
 * otomatis whitelist (pelanggan men-whitelist IP keliru, lalu proxy-nya
 * tidak jalan dan dia mengira kita yang bermasalah).
 *
 * Akar masalahnya: "x-forwarded-for" bisa dikirim siapa saja. Yang tidak bisa
 * dipalsukan hanyalah bagian yang DITAMBAHKAN proxy di depan aplikasi, karena
 * setiap proxy menambahkan alamat pemanggilnya di UJUNG KANAN rantai.
 *
 *   client mengirim "x-forwarded-for: 1.2.3.4"
 *   → aplikasi menerima "1.2.3.4, <IP asli>"
 *
 * Jadi entri paling kiri justru nilai karangan client, dan entri yang
 * ditambahkan proxy terluarlah yang benar.
 *
 * TRUSTED_PROXY_HOPS menyatakan berapa proxy tepercaya yang berdiri di depan
 * aplikasi, dan itu menentukan entri ke berapa dari kanan yang dibaca:
 *
 *   Railway                  → 1
 *   Cloudflare (proxied) + Railway → 2
 *   Netlify / Vercel         → 0, keduanya mengisi header khususnya sendiri
 *   lokal / tanpa proxy      → 0
 *
 * Angkanya WAJIB cocok dengan kenyataan. Terlalu kecil berarti membaca nilai
 * karangan client; terlalu besar berarti membaca IP internal platform dan
 * semua pengunjung berbagi satu ember rate limit.
 */

/** Header yang DIISI PLATFORM dan ditimpa di edge, jadi tidak bisa dipalsukan. */
const HEADER_PLATFORM = ["x-nf-client-connection-ip", "x-vercel-forwarded-for"] as const;

function trustedHops(): number {
  const raw = process.env.TRUSTED_PROXY_HOPS?.trim();
  if (!raw) return 0;
  const nilai = Number(raw);
  return Number.isInteger(nilai) && nilai > 0 ? nilai : 0;
}

let sudahMemperingatkan = false;

/**
 * Peringatan sekali jalan kalau aplikasi jelas berada di belakang proxy tapi
 * TRUSTED_PROXY_HOPS belum diisi — diam-diam membaca nilai yang bisa dikarang
 * jauh lebih berbahaya daripada satu baris log.
 */
function peringatkanSekali(): void {
  if (sudahMemperingatkan || process.env.NODE_ENV !== "production") return;
  sudahMemperingatkan = true;
  console.warn(
    "[ip] TRUSTED_PROXY_HOPS belum di-set padahal ada x-forwarded-for. " +
      "IP client dibaca dari entri paling kiri, yang BISA DIPALSUKAN client. " +
      "Set TRUSTED_PROXY_HOPS=1 di Railway (2 kalau lewat Cloudflare proxied).",
  );
}

export function getClientIp(headers: Headers): string {
  const hops = trustedHops();
  const rantai = (headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((bagian) => bagian.trim())
    .filter(Boolean);

  if (hops > 0) {
    // Dihitung dari kanan. Kalau rantainya lebih pendek dari yang diharapkan
    // (konfigurasi tidak cocok), ambil yang paling kiri — itu nilai terbaik
    // yang tersedia, dan tetap lebih berguna daripada "unknown" yang membuat
    // semua pengunjung berbagi satu ember rate limit.
    const nilai = rantai[Math.max(0, rantai.length - hops)];
    if (nilai) return stripIpv4Mapped(nilai);
  } else {
    for (const nama of HEADER_PLATFORM) {
      const nilai = headers.get(nama)?.split(",")[0]?.trim();
      if (nilai) return stripIpv4Mapped(nilai);
    }
    if (rantai.length > 0) {
      peringatkanSekali();
      return stripIpv4Mapped(rantai[0]);
    }
  }

  const real = headers.get("x-real-ip")?.trim();
  return real ? stripIpv4Mapped(real) : "unknown";
}

function stripIpv4Mapped(ip: string): string {
  const match = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip);
  return match ? match[1] : ip;
}

function isPublicIpv4(ip: string): boolean {
  const [a, b] = ip.split(".").map(Number);
  if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 168) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  return true;
}

export const publicIpv4Schema = z
  .string({ error: "IP wajib diisi." })
  .trim()
  .refine((ip) => isIPv4(ip), { error: "Format IP tidak valid. Contoh yang benar: 103.10.20.30" })
  .refine((ip) => isPublicIpv4(ip), { error: "Gunakan IP publik (bukan IP lokal seperti 192.168.x.x)." });

export { isIPv4 };
