/** No marketplace service fee when you order directly. */
export const BEBAS_BIAYA_ADMIN = "No service fee";
export const WHATSAPP_NUMBER = "62895325425299";

export function whatsappLink(text: string): string {
  return `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(text)}`;
}

export function waExtendLink(orderNo: string, expiresLabel: string): string {
  return whatsappLink(
    `Hi dmproxy, I'd like to renew my proxy.\n\nOrder number: ${orderNo}\nExpires: ${expiresLabel}\n\nPlease let me know how to pay. Thank you.`,
  );
}

/** Order a new package directly via WhatsApp. */
export function waOrderLink(paket: { kategori: string; ip: number; bandwidthGb: number; harga: string }): string {
  return whatsappLink(
    `Hi dmproxy, I'd like to place an order.\n\nPackage: ${paket.kategori} ${paket.ip} IP / ${paket.bandwidthGb} GB\nPrice: ${paket.harga}\n\nPlease let me know how to pay. Thank you.`,
  );
}

/** Ask about packages without naming a specific one. */
export function waOrderGeneralLink(): string {
  return whatsappLink(
    "Hi dmproxy, I'd like to order a proxy. Could you help me pick a package? Thank you.",
  );
}

export function waQuotaLink(orderNo: string): string {
  return whatsappLink(
    `Hi dmproxy, the IP replace quota for order ${orderNo} has run out. Could you help?`,
  );
}

export function waHelpLink(orderNo?: string): string {
  return whatsappLink(
    orderNo
      ? `Hi dmproxy, I need help with proxy order ${orderNo}.`
      : "Hi dmproxy, I need help with my proxy order.",
  );
}

export function customerPath(orderNo: string): string {
  return `/orders/${encodeURIComponent(orderNo)}`;
}

/** Chat ke nomor customer (nomor kanonik 62…, lihat lib/wa-number.ts). */
export function waTo(number: string, text: string): string {
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
}

export function waClaimCodeMessage(orderNo: string, code: string, dashboardUrl: string): string {
  return [
    "Hi! Your proxy order is ready.",
    "",
    `Order number: ${orderNo}`,
    `Claim code: ${code}`,
    "",
    `Open ${dashboardUrl}, sign up / log in with this WhatsApp number, then enter the code above to see your order.`,
    "",
    "Thank you — dmproxy",
  ].join("\n");
}

export function waExpiryMessage(orderNo: string, expiresLabel: string, daysLeft: number, dashboardUrl: string): string {
  const kapan = daysLeft <= 0 ? "today" : `in ${daysLeft} day${daysLeft === 1 ? "" : "s"}`;
  return [
    `Hi! Your proxy (${orderNo}) will expire ${kapan}, on ${expiresLabel}.`,
    "",
    "Reply to this chat if you'd like to renew — same price, no service fee.",
    `See the details at ${dashboardUrl}`,
    "",
    "Reply STOP if you no longer want these reminders.",
  ].join("\n");
}

/**
 * Pesan serah terima untuk ditempel ke chat Shopee.
 *
 * Ditulis dalam bahasa Indonesia karena pembelinya di Shopee Indonesia.
 *
 * Dua hal yang disengaja:
 *
 * 1. TANPA "https://". Shopee memblokir pesan yang memuat tautan penuh,
 *    jadi alamatnya ditulis polos — pembeli menyalinnya sendiri ke browser.
 * 2. Memberi TAUTAN LANGSUNG ke halaman pesanan, bukan menyuruh pembeli
 *    menggulir halaman depan dan mencari kotak pencarian. Lebih pendek,
 *    lebih kecil peluang salah ketik nomor, dan tidak ikut berubah kalau
 *    judul bagian di halaman depan nanti diganti.
 */
export function pesanSerahTerima(input: {
  host: string;
  orderNo: string;
  expiresLabel: string;
  rotating: boolean;
  claimCode: string | null;
  claimExpiresLabel: string | null;
}): string {
  const { host, orderNo, expiresLabel, rotating, claimCode, claimExpiresLabel } = input;

  const baris: string[] = [
    "Pesanan sudah aktif kak 🙌",
    "",
    rotating ? "Kunci API dan cara pakainya ada di sini:" : "Daftar proxy-nya ada di sini:",
    `${host}/orders/${orderNo}`,
    "",
    `Kalau tautannya tidak bisa dibuka, ketik ${host} di browser, lalu masukkan nomor pesanan: ${orderNo}`,
    "",
    `Masa aktif sampai ${expiresLabel}.`,
  ];

  if (claimCode) {
    baris.push(
      "",
      "Biar semua pesanan kakak jadi satu halaman dan bisa diperpanjang sendiri, daftar akun di:",
      `${host}/account/register`,
      `lalu masukkan kode klaim: ${claimCode}`,
      ...(claimExpiresLabel ? [`(kode berlaku sampai ${claimExpiresLabel})`] : []),
    );
  }

  baris.push("", "Kalau ada kendala tinggal chat ya kak 🙏");

  return baris.join("\n");
}

/**
 * Pesan penawaran perpanjangan siap tempel (Shopee / WhatsApp).
 * Ditulis tanpa "https://" agar aman dikirim lewat chat Shopee maupun WA.
 */
export function pesanPerpanjangan(input: {
  host: string;
  orderNo: string;
  namaCustomer?: string | null;
  planName: string;
  specLabel: string;
  durationDays: number;
  priceRp: number | null;
  expiresLabel: string;
  rotating: boolean;
}): string {
  const sapaan = input.namaCustomer ? `Halo kak ${input.namaCustomer} 👋` : "Halo kak 👋";
  const hargaBaris =
    input.priceRp && input.priceRp > 0
      ? `• Harga perpanjangan: Rp${new Intl.NumberFormat("id-ID").format(input.priceRp)} (bebas biaya admin)`
      : "• Harga perpanjangan: -";
  const lanjutan = input.rotating
    ? `Setelah pembayaran terkonfirmasi, masa aktif langsung kami perpanjang ${input.durationDays} hari dan API key tetap sama seperti sebelumnya.`
    : `Setelah pembayaran terkonfirmasi, masa aktif langsung kami perpanjang ${input.durationDays} hari — akun & daftar proxy tetap sama seperti sebelumnya (tidak perlu setting ulang).`;

  return [
    sapaan,
    "",
    `Berikut detail perpanjangan proxy untuk pesanan ${input.orderNo}:`,
    "",
    `• Paket: ${input.planName}`,
    `• Spesifikasi: ${input.specLabel}`,
    `• Durasi aktif: ${input.durationDays} hari`,
    `• Masa aktif saat ini s/d: ${input.expiresLabel}`,
    hargaBaris,
    "",
    lanjutan,
    "Kalau ingin langsung diproses perpanjangannya, tinggal konfirmasi lewat chat ini ya kak 🙌",
    "",
    `Cek status pesanan: ${input.host}/orders/${input.orderNo}`,
    "Terima kasih kak 🙏 — dmproxy",
  ].join("\n");
}
