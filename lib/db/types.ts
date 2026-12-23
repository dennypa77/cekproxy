export type AccountStatus = "available" | "assigned" | "disabled";
export type ReplaceLogStatus = "pending" | "success" | "failed";

export interface WebshareAccount {
  id: string;
  label: string;
  email: string | null;
  api_key: string;
  status: AccountStatus;
  catatan: string | null;
  created_at: string;
  /** Info plan Webshare (diisi saat API key divalidasi). */
  proxy_type: string | null;
  proxy_subtype: string | null;
  proxy_count: number | null;
  bandwidth_limit_gb: number | null;
  plan_synced_at: string | null;
  /** Ikut menyumbang proxy ke pool rotating. */
  rotating_enabled: boolean;
  /** GB yang disisakan untuk customer statis (null = tanpa cadangan). */
  rotating_reserve_gb: number | null;
}

export type OrderType = "static" | "rotating" | "static_pool";
export type RotatingPoolCategory = "datacenter" | "residential" | "mix";

export interface StaticPoolSlot {
  id: string;
  order_id: string;
  slot_index: number;
  country_code: string;
  account_id: string | null;
  proxy_ip: string;
  proxy_port: number;
  proxy_user: string;
  proxy_pass: string;
  updated_at: string;
}

export interface NewStaticPoolSlotInput {
  slot_index: number;
  country_code: string;
  account_id: string | null;
  proxy_ip: string;
  proxy_port: number;
  proxy_user: string;
  proxy_pass: string;
}

export interface NewStaticPoolOrderInput {
  shopee_order_no: string;
  nama_customer: string | null;
  expires_at: string;
  api_key: string;
  rate_per_minute: number;
  replace_quota: number;
  catatan: string | null;
  wa_number?: string | null;
  rotating_pool: RotatingPoolCategory;
  rotating_bandwidth_gb: number;
  slots: NewStaticPoolSlotInput[];
}

export interface Order {
  id: string;
  shopee_order_no: string;
  /** 'static' = 1 pesanan 1 akun. 'rotating' = pool gabungan, akses lewat api_key. */
  order_type: OrderType;
  /** Kunci API khusus pesanan rotating. */
  api_key: string | null;
  /** Batas permintaan API rotating per menit. */
  rate_per_minute: number;
  rotating_pool?: RotatingPoolCategory | null;
  rotating_bandwidth_gb?: number | null;
  rotating_bytes_used?: number;
  account_id: string | null;
  nama_customer: string | null;
  expires_at: string;
  replace_quota: number;
  replace_used: number;
  replace_lock_until: string | null;
  is_active: boolean;
  catatan: string | null;
  created_at: string;
  /** Akun customer yang mengklaim pesanan ini (null = belum diklaim). */
  customer_id: string | null;
  claimed_at: string | null;
  /** Kode klaim sekali pakai; null begitu pesanan diklaim. */
  claim_code: string | null;
  claim_code_expires_at: string | null;
  /** Nomor WhatsApp pembeli (format 62…), dipakai kirim kode klaim & pengingat. */
  wa_number: string | null;
}

export interface ReplaceLog {
  id: string;
  order_id: string;
  old_ip: string;
  new_country: string;
  status: ReplaceLogStatus;
  error: string | null;
  replacement_id: number | null;
  created_at: string;
}

export type DbErrorCode =
  | "DUPLICATE"
  | "ACCOUNT_NOT_AVAILABLE"
  | "ORDER_NOT_FOUND"
  | "CLAIM_CODE_INVALID"
  | "CLAIM_CODE_EXPIRED"
  | "ALREADY_CLAIMED"
  | "INVOICE_NOT_FOUND"
  | "INVOICE_STATUS_INVALID"
  | "TOO_MANY_INVOICES"
  | "AMOUNT_COLLISION"
  | "UNKNOWN";

export class DbError extends Error {
  constructor(
    public readonly code: DbErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "DbError";
  }
}

export interface NewAccountInput {
  label: string;
  email: string | null;
  api_key: string;
  catatan: string | null;
  proxy_type?: string | null;
  proxy_subtype?: string | null;
  proxy_count?: number | null;
  bandwidth_limit_gb?: number | null;
  plan_synced_at?: string | null;
}

export type AccountPatch = Partial<
  Pick<
    WebshareAccount,
    | "label"
    | "email"
    | "api_key"
    | "status"
    | "catatan"
    | "proxy_type"
    | "proxy_subtype"
    | "proxy_count"
    | "bandwidth_limit_gb"
    | "plan_synced_at"
    | "rotating_enabled"
    | "rotating_reserve_gb"
  >
>;

export interface NewOrderInput {
  shopee_order_no: string;
  account_id: string;
  nama_customer: string | null;
  expires_at: string;
  replace_quota: number;
  catatan: string | null;
  wa_number?: string | null;
}

export type OrderPatch = Partial<
  Pick<
    Order,
    | "shopee_order_no"
    | "nama_customer"
    | "expires_at"
    | "replace_quota"
    | "replace_used"
    | "is_active"
    | "catatan"
    | "api_key"
    | "rate_per_minute"
    | "customer_id"
    | "claimed_at"
    | "claim_code"
    | "claim_code_expires_at"
    | "wa_number"
  >
>;

export interface NewRotatingOrderInput {
  shopee_order_no: string;
  nama_customer: string | null;
  expires_at: string;
  api_key: string;
  rate_per_minute: number;
  rotating_pool?: RotatingPoolCategory;
  rotating_bandwidth_gb?: number;
  catatan: string | null;
  wa_number?: string | null;
}

export interface NewReplaceLogInput {
  order_id: string;
  old_ip: string;
  new_country: string;
  status: ReplaceLogStatus;
  error: string | null;
  replacement_id: number | null;
}

export interface Customer {
  id: string;
  /** Kanonik: digit saja, diawali 62. */
  wa_number: string;
  nama: string;
  password_hash: string;
  /** Dinaikkan saat password diganti / akun diblokir → sesi lama batal. */
  session_version: number;
  is_blocked: boolean;
  created_at: string;
  last_login_at: string | null;
}

export interface NewCustomerInput {
  wa_number: string;
  nama: string;
  password_hash: string;
}

export type CustomerPatch = Partial<
  Pick<Customer, "nama" | "password_hash" | "session_version" | "is_blocked" | "last_login_at">
>;

export type WaTemplate = "claim_code" | "expiry_h3" | "expiry_h1" | "expired" | "manual";

export interface WaMessage {
  id: string;
  order_id: string | null;
  customer_id: string | null;
  to_number: string;
  template: WaTemplate;
  status: "sent" | "failed";
  error: string | null;
  provider_id: string | null;
  created_at: string;
}

export interface NewWaMessageInput {
  order_id: string | null;
  customer_id: string | null;
  to_number: string;
  template: WaTemplate;
  status: "sent" | "failed";
  error: string | null;
  provider_id: string | null;
}

export type InvoiceStatus =
  | "menunggu_bayar"
  | "menunggu_verifikasi"
  | "disetujui"
  | "ditolak"
  | "kedaluwarsa"
  | "dibatalkan";

export type InvoiceJenis = "baru" | "perpanjangan";

export type InvoiceProduk = "statis" | "rotating";

export interface Invoice {
  id: string;
  invoice_no: string;
  customer_id: string;
  jenis: InvoiceJenis;
  /**
   * 'statis'   = 1 pesanan 1 akun; ip & bandwidth_gb terisi, rate_per_minute null.
   * 'rotating' = pool gabungan; ip & bandwidth_gb 0, rate_per_minute terisi.
   * Aturan ini ditegakkan constraint di migrasi 0006, bukan hanya di sini.
   */
  produk: InvoiceProduk;
  /** Snapshot katalog saat invoice dibuat (harga bisa berubah kemudian). */
  paket_sku: string;
  paket_nama: string;
  kategori: string;
  ip: number;
  bandwidth_gb: number;
  masa_aktif_hari: number;
  harga_rp: number;
  /** Batas permintaan API per menit; hanya untuk produk rotating. */
  rate_per_minute: number | null;
  /**
   * Negara yang diminta customer saat checkout.
   * 'RANDOM' = admin yang pilih · 'US:2,KR:3' = rincian per negara ·
   * null = invoice lama, dibuat sebelum lokasi wajib diisi.
   */
  lokasi: string | null;
  kode_unik: number;
  /** harga_rp + kode_unik — nominal yang harus ditransfer. */
  total_rp: number;
  metode: string;
  status: InvoiceStatus;
  /** Pesanan yang diperpanjang (khusus jenis perpanjangan). */
  extend_order_id: string | null;
  /** Pesanan hasil persetujuan. */
  order_id: string | null;
  expires_at: string;
  created_at: string;
  paid_claimed_at: string | null;
  approved_at: string | null;
  rejected_at: string | null;
  expired_at: string | null;
  canceled_at: string | null;
  catatan_customer: string | null;
  /** Catatan internal admin; tidak pernah ditampilkan ke customer. */
  catatan_admin: string | null;
  alasan_tolak: string | null;
  /** Nomor referensi Tripay. Null = invoice jalur manual. */
  tripay_reference: string | null;
  tripay_checkout_url: string | null;
  /** Saat gateway memastikan uang masuk — beda dari paid_claimed_at. */
  tripay_paid_at: string | null;
}

export interface NewInvoiceInput {
  customer_id: string;
  jenis: InvoiceJenis;
  produk: InvoiceProduk;
  paket_sku: string;
  paket_nama: string;
  kategori: string;
  ip: number;
  bandwidth_gb: number;
  masa_aktif_hari: number;
  harga_rp: number;
  rate_per_minute: number | null;
  lokasi: string | null;
  metode: string;
  extend_order_id: string | null;
  catatan: string | null;
  ttlJam: number;
  maksAktif: number;
}

/** Semua akses database lewat interface ini (Supabase atau memori untuk mode test). */
export interface Repo {
  listAccounts(): Promise<WebshareAccount[]>;
  getAccount(id: string): Promise<WebshareAccount | null>;
  findAccountByApiKey(apiKey: string): Promise<WebshareAccount | null>;
  createAccount(input: NewAccountInput): Promise<WebshareAccount>;
  updateAccount(id: string, patch: AccountPatch): Promise<void>;
  deleteAccount(id: string): Promise<void>;

  listOrders(): Promise<Order[]>;
  getOrder(id: string): Promise<Order | null>;
  getOrderByNo(orderNo: string): Promise<Order | null>;
  getOrderByApiKey(apiKey: string): Promise<Order | null>;
  createOrder(input: NewOrderInput): Promise<Order>;
  createRotatingOrder(input: NewRotatingOrderInput): Promise<Order>;
  createStaticPoolOrder(input: NewStaticPoolOrderInput): Promise<Order>;
  listStaticPoolSlots(orderId: string): Promise<StaticPoolSlot[]>;
  getStaticPoolSlot(orderId: string, slotIndex: number): Promise<StaticPoolSlot | null>;
  updateStaticPoolSlot(
    slotId: string,
    patch: Partial<Pick<StaticPoolSlot, "country_code" | "account_id" | "proxy_ip" | "proxy_port" | "proxy_user" | "proxy_pass">>,
  ): Promise<StaticPoolSlot>;
  countStaticPoolSlotsByOrder(): Promise<Record<string, number>>;
  updateOrder(id: string, patch: OrderPatch): Promise<void>;
  setOrderAccount(orderId: string, accountId: string | null): Promise<void>;
  extendOrder(orderId: string, days: number, newOrderNo: string | null): Promise<Order>;
  meterRotatingTraffic(input: {
    orderId: string;
    apiKey: string | null;
    sessionId: string;
    bytes: number;
    close: boolean;
  }): Promise<number>;

  /** Naikkan replace_used + kunci proses secara atomik. false = tidak boleh replace. */
  tryStartReplace(orderId: string, lockSeconds: number): Promise<boolean>;
  releaseReplaceLock(orderId: string, rollback: boolean): Promise<void>;
  decrementReplaceUsed(orderId: string): Promise<void>;

  insertReplaceLog(input: NewReplaceLogInput): Promise<ReplaceLog>;
  listReplaceLogs(orderId: string, limit: number): Promise<ReplaceLog[]>;
  listPendingReplaceLogs(orderId: string): Promise<ReplaceLog[]>;
  /** Ubah log pending menjadi final. true jika log masih pending (klaim berhasil). */
  resolvePendingLog(logId: string, status: "success" | "failed", error: string | null): Promise<boolean>;

  listCustomers(): Promise<Customer[]>;
  getCustomer(id: string): Promise<Customer | null>;
  getCustomerByWa(waNumber: string): Promise<Customer | null>;
  createCustomer(input: NewCustomerInput): Promise<Customer>;
  updateCustomer(id: string, patch: CustomerPatch): Promise<void>;
  listOrdersByCustomer(customerId: string): Promise<Order[]>;
  /** Atomik: tautkan pesanan ke akun & matikan kodenya. Lempar DbError kalau kode tidak sah. */
  claimOrder(code: string, customerId: string): Promise<Order>;

  /**
   * Invoice sengaja tidak punya updateInvoice/InvoicePatch: setiap perubahan
   * status menyangkut uang, jadi harus lewat fungsi atomik di bawah ini.
   */
  listInvoices(): Promise<Invoice[]>;
  getInvoice(id: string): Promise<Invoice | null>;
  getInvoiceByNoForCustomer(invoiceNo: string, customerId: string): Promise<Invoice | null>;
  /**
   * Baca invoice lewat nomornya tanpa filter customer.
   *
   * HANYA untuk callback payment gateway, yang datang dari server Tripay
   * dan tidak membawa sesi siapa pun. Jalur yang dipicu browser WAJIB
   * memakai getInvoiceByNoForCustomer supaya nomor invoice orang lain tidak
   * bisa ditebak-tebak.
   */
  getInvoiceByNo(invoiceNo: string): Promise<Invoice | null>;
  listInvoicesByCustomer(customerId: string): Promise<Invoice[]>;
  createInvoice(input: NewInvoiceInput): Promise<Invoice>;
  /** true = baru berubah jadi menunggu verifikasi, false = sudah pernah ditandai. */
  markInvoicePaid(invoiceId: string, customerId: string, catatan: string | null): Promise<boolean>;
  /** Simpan hasil pembuatan transaksi gateway. false = invoice sudah tidak menunggu bayar. */
  setInvoiceTripay(invoiceId: string, reference: string, checkoutUrl: string): Promise<boolean>;
  /**
   * Callback gateway: catat bahwa uangnya benar-benar masuk.
   *
   * Beda dari markInvoicePaid, yang cuma pengakuan customer. Idempoten:
   * callback kedua untuk invoice yang sudah disetujui mengembalikan
   * invoice apa adanya tanpa mengubah apa pun.
   */
  markInvoicePaidTripay(reference: string, merchantRef: string): Promise<Invoice>;
  cancelInvoice(invoiceId: string, customerId: string): Promise<void>;
  /** Klaim akun + buat/perpanjang pesanan + tandai invoice lunas (satu transaksi). */
  approveInvoice(
    invoiceId: string,
    accountId: string | null,
    expiresAt: string,
    replaceQuota: number,
    catatan: string | null,
  ): Promise<Order>;
  rejectInvoice(invoiceId: string, alasan: string): Promise<void>;
  expireInvoice(invoiceId: string): Promise<void>;
  /** Sapu invoice yang lewat tempo; mengembalikan nomor invoice yang kena. */
  expireDueInvoices(): Promise<string[]>;

  insertWaMessage(input: NewWaMessageInput): Promise<WaMessage>;
  listWaMessages(limit: number): Promise<WaMessage[]>;
  /** Sudah pernah terkirim sukses untuk pesanan + jenis pesan ini? */
  waMessageSent(orderId: string, template: WaTemplate): Promise<boolean>;

  rateLimitHit(key: string, windowSeconds: number): Promise<number>;
  rateLimitPeek(key: string): Promise<number>;

  cacheGet<T>(key: string): Promise<T | null>;
  cacheSet(key: string, value: unknown, ttlSeconds: number): Promise<void>;
  cacheDelete(key: string): Promise<void>;

  /** Override harga per SKU yang diatur admin (kosong = pakai bawaan lib/pricing.ts). */
  listPriceOverrides(): Promise<Record<string, number>>;
  savePriceOverrides(updates: { sku: string; harga_rp: number }[], deletes: string[]): Promise<void>;
}
