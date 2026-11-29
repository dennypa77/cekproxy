import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { tripayAktif, bacaCallback, verifikasiCallback } from "@/lib/tripay";
import { penuhiSetelahBayar } from "@/lib/services/pemenuhan";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/tripay/callback
 *
 * Dipanggil server Tripay saat status pembayaran berubah. Ini satu-satunya
 * jalur yang bisa mengubah invoice menjadi lunas tanpa campur tangan
 * manusia, jadi urutannya tidak boleh dibalik:
 *
 *   1. verifikasi signature atas body MENTAH   ← sebelum apa pun dibaca
 *   2. hanya status PAID yang diproses
 *   3. tandai lunas (idempoten di dalam SQL)
 *   4. baru coba penuhi pesanannya
 *
 * Balasan selalu JSON {success: true} untuk hal yang bukan kesalahan kita,
 * termasuk pembayaran yang gagal dipenuhi otomatis: Tripay mengirim ulang
 * callback yang dibalas error, dan mengulang callback untuk pembayaran yang
 * sudah tercatat lunas hanya menambah kebisingan tanpa memperbaiki apa pun.
 */
export async function POST(request: Request) {
  // Gateway belum dikonfigurasi: route-nya memang tidak ada. Tanpa private
  // key, signature tidak bisa diverifikasi — dan callback tak terverifikasi
  // sama saja membiarkan siapa pun menandai invoice lunas.
  if (!tripayAktif()) return NextResponse.json({ success: false }, { status: 404 });

  const bodyMentah = await request.text();
  if (!verifikasiCallback(bodyMentah, request.headers.get("x-callback-signature"))) {
    console.warn("[tripay] callback dengan signature tidak sah ditolak");
    return NextResponse.json({ success: false, message: "Invalid signature" }, { status: 401 });
  }

  let json: unknown;
  try {
    json = JSON.parse(bodyMentah);
  } catch {
    return NextResponse.json({ success: false, message: "Invalid JSON" }, { status: 400 });
  }

  const isi = bacaCallback(json);
  if (!isi) return NextResponse.json({ success: false, message: "Unknown payload" }, { status: 400 });

  // UNPAID / EXPIRED / FAILED tidak perlu tindakan: invoice akan hangus
  // sendiri lewat sapuan kedaluwarsa yang sudah ada.
  if (isi.status !== "PAID") {
    return NextResponse.json({ success: true });
  }

  let invoice;
  try {
    invoice = await db().markInvoicePaidTripay(isi.reference, isi.merchantRef);
  } catch (error) {
    console.error("[tripay] gagal menandai lunas", isi.merchantRef, error);
    // Invoice tidak ketemu atau statusnya tidak masuk akal — mengulang
    // callback tidak akan mengubah apa pun, jadi jangan minta diulang.
    return NextResponse.json({ success: true, message: "Ignored" });
  }

  const customer = await db().getCustomer(invoice.customer_id);
  const hasil = await penuhiSetelahBayar(invoice, customer);

  console.info(
    "[tripay] pembayaran terkonfirmasi",
    invoice.invoice_no,
    hasil.otomatis ? `otomatis → ${hasil.orderNo}` : `manual → ${hasil.alasan}`,
  );

  return NextResponse.json({ success: true });
}
