import { jsonOk } from "@/lib/api-route";
import { getClientIp, isIPv4 } from "@/lib/ip";
import type { MyIpResponse } from "@/lib/public-types";

export const dynamic = "force-dynamic";

/**
 * Header yang ikut ditampilkan saat diagnosa, untuk mengenali platform.
 * Sengaja daftar tetap — bukan seluruh header — supaya cookie dan token
 * tidak ikut terbawa walau diagnosanya sedang menyala.
 */
const HEADER_DIAGNOSA = [
  "x-real-ip",
  "x-envoy-external-address",
  "cf-connecting-ip",
  "x-nf-client-connection-ip",
  "x-vercel-forwarded-for",
  "forwarded",
] as const;

/**
 * Diagnosa rantai proxy.
 *
 * Mati kecuali IP_DEBUG diisi, dan baru menyala kalau permintaannya membawa
 * ?debug=<nilai IP_DEBUG yang sama>. Jadi kalaupun variabelnya lupa dimatikan,
 * isinya tidak terbuka untuk umum.
 *
 * Gunanya satu: menentukan TRUSTED_PROXY_HOPS yang benar saat pindah hosting,
 * tanpa menebak. Menebak di sini berakibat nyata — terlalu kecil membuat rate
 * limit bisa ditembus header palsu, terlalu besar membuat semua pengunjung
 * terbaca sebagai IP infrastruktur yang sama dan fitur whitelist mengisikan
 * alamat keliru ke pelanggan.
 */
function diagnosa(request: Request): MyIpResponse["debug"] | undefined {
  const token = process.env.IP_DEBUG?.trim();
  if (!token) return undefined;

  const diminta = new URL(request.url).searchParams.get("debug");
  if (diminta !== token) return undefined;

  const rantai = (request.headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((bagian) => bagian.trim())
    .filter(Boolean);

  const headerLain: Record<string, string> = {};
  for (const nama of HEADER_DIAGNOSA) {
    const nilai = request.headers.get(nama);
    if (nilai) headerLain[nama] = nilai;
  }

  return {
    xForwardedFor: rantai,
    panjangRantai: rantai.length,
    // Tanpa header palsu, seluruh rantai ditambahkan proxy, jadi entri paling
    // kiri adalah pengunjungnya — dan jaraknya dari kanan itulah nilai hops
    // yang benar. Panggil endpoint ini TANPA mengirim x-forwarded-for sendiri
    // supaya angkanya sahih.
    saranHops: rantai.length > 0 ? rantai.length : null,
    headerLain,
  };
}

export async function GET(request: Request) {
  const ip = getClientIp(request.headers);
  const known = ip !== "unknown";
  return jsonOk<MyIpResponse>({
    ip: known ? ip : null,
    isIPv4: known && isIPv4(ip),
    debug: diagnosa(request),
  });
}
