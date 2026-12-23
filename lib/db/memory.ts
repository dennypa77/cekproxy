import "server-only";
import { randomUUID } from "node:crypto";
import {
  type Customer,
  DbError,
  type Invoice,
  type Order,
  type ReplaceLog,
  type Repo,
  type StaticPoolSlot,
  type WaMessage,
  type WebshareAccount,
} from "./types";
import { hashPasswordSync } from "../password";

/**
 * Database di memori — HANYA untuk mode test lokal tanpa Supabase.
 * Data hilang saat server restart. Isi awal sama dengan supabase/seed.sql.
 */
interface MemoryState {
  accounts: WebshareAccount[];
  orders: Order[];
  customers: Customer[];
  invoices: Invoice[];
  waMessages: WaMessage[];
  logs: ReplaceLog[];
  rate: Map<string, { count: number; expiresAt: number }>;
  cache: Map<string, { value: unknown; expiresAt: number }>;
  rotatingMeter?: Map<string, { orderId: string; granted: number; closed: boolean }>;
  priceOverrides?: Map<string, number>;
  staticPoolSlots?: StaticPoolSlot[];
}

const DAY = 86_400_000;

function seed(): MemoryState {
  const now = Date.now();
  const created = new Date(now).toISOString();
  return {
    accounts: [
      {
        id: "00000000-0000-4000-8000-000000000001",
        label: "Akun Demo 1",
        email: "demo1@example.com",
        api_key: "mock-key-1",
        status: "assigned",
        catatan: "Data contoh mode test: 150 proxy, bandwidth 84%",
        created_at: created,
        proxy_type: "dedicated",
        proxy_subtype: "default",
        proxy_count: 150,
        bandwidth_limit_gb: 250,
        plan_synced_at: created,
        rotating_enabled: true,
        rotating_reserve_gb: 20,
      },
      {
        id: "00000000-0000-4000-8000-000000000002",
        label: "Akun Demo 2",
        email: "demo2@example.com",
        api_key: "mock-key-2",
        status: "assigned",
        catatan: "Data contoh mode test: 10 proxy, bandwidth 97%",
        created_at: created,
        proxy_type: "dedicated",
        proxy_subtype: "residential",
        proxy_count: 10,
        bandwidth_limit_gb: 100,
        plan_synced_at: created,
        rotating_enabled: false,
        rotating_reserve_gb: null,
      },
      {
        id: "00000000-0000-4000-8000-000000000003",
        label: "Akun Demo 3",
        email: "demo3@example.com",
        api_key: "mock-key-3",
        status: "available",
        catatan: 'Data contoh mode test: akun kosong untuk mencoba "Tambah pesanan"',
        created_at: created,
        proxy_type: "dedicated",
        proxy_subtype: "isp",
        proxy_count: 25,
        bandwidth_limit_gb: 50,
        plan_synced_at: created,
        rotating_enabled: true,
        rotating_reserve_gb: null,
      },
    ],
    orders: [
      {
        id: "00000000-0000-4000-8000-000000000011",
        shopee_order_no: "DEMOAKTIF001",
        order_type: "static",
        api_key: null,
        rate_per_minute: 60,
        account_id: "00000000-0000-4000-8000-000000000001",
        nama_customer: "Budi (contoh)",
        expires_at: new Date(now + 30 * DAY).toISOString(),
        replace_quota: 10,
        replace_used: 2,
        replace_lock_until: null,
        is_active: true,
        catatan: "Pesanan contoh: aktif 30 hari",
        created_at: created,
        customer_id: "00000000-0000-4000-8000-000000000021",
        claimed_at: created,
        claim_code: null,
        claim_code_expires_at: null,
        wa_number: "628123456789",
      },
      {
        id: "00000000-0000-4000-8000-000000000012",
        shopee_order_no: "DEMOEXPIRE002",
        order_type: "static",
        api_key: null,
        rate_per_minute: 60,
        account_id: "00000000-0000-4000-8000-000000000002",
        nama_customer: "Siti (contoh)",
        expires_at: new Date(now + 2 * DAY).toISOString(),
        replace_quota: 3,
        replace_used: 3,
        replace_lock_until: null,
        is_active: true,
        catatan: "Pesanan contoh: expired 2 hari lagi, kuota replace habis",
        created_at: created,
        customer_id: null,
        claimed_at: null,
        claim_code: "K7M2P-9XQ4T",
        claim_code_expires_at: new Date(now + 7 * DAY).toISOString(),
        wa_number: "628123456789",
      },
      {
        id: "00000000-0000-4000-8000-000000000013",
        shopee_order_no: "DEMOROTATE003",
        order_type: "rotating",
        api_key: "dmr_11112222333344445555666677778888",
        rate_per_minute: 60,
        account_id: null,
        nama_customer: "Rudi (contoh)",
        expires_at: new Date(now + 30 * DAY).toISOString(),
        replace_quota: 0,
        replace_used: 0,
        replace_lock_until: null,
        is_active: true,
        catatan: "Pesanan contoh: produk rotating (API)",
        created_at: created,
        customer_id: null,
        claimed_at: null,
        claim_code: null,
        claim_code_expires_at: null,
        wa_number: null,
      },
      {
        id: "00000000-0000-4000-8000-000000000014",
        shopee_order_no: "DEMOROTEXP004",
        order_type: "rotating",
        api_key: "dmr_99998888777766665555444433332222",
        rate_per_minute: 30,
        account_id: null,
        nama_customer: "Tia (contoh)",
        expires_at: new Date(now - DAY).toISOString(),
        replace_quota: 0,
        replace_used: 0,
        replace_lock_until: null,
        is_active: true,
        catatan: "Pesanan contoh: rotating yang sudah expired",
        created_at: created,
        customer_id: null,
        claimed_at: null,
        claim_code: null,
        claim_code_expires_at: null,
        wa_number: null,
      },
    ],
    customers: [
      {
        id: "00000000-0000-4000-8000-000000000021",
        wa_number: "628123456789",
        nama: "Rudi (contoh)",
        password_hash: hashPasswordSync("demo1234"),
        session_version: 1,
        is_blocked: false,
        created_at: created,
        last_login_at: null,
      },
    ],
    invoices: [],
    waMessages: [],
    logs: [],
    rate: new Map(),
    cache: new Map(),
  };
}

const globalStore = globalThis as unknown as { __dmMemoryDb?: MemoryState };

function state(): MemoryState {
  globalStore.__dmMemoryDb ??= seed();
  return globalStore.__dmMemoryDb;
}

const clone = <T>(value: T): T => structuredClone(value);
/** Status invoice yang masih "memegang" nominal unik & slot customer. */
const AKTIF = ["menunggu_bayar", "menunggu_verifikasi"];
const byCreatedDesc = (a: { created_at: string }, b: { created_at: string }) =>
  b.created_at.localeCompare(a.created_at);

function findOrder(id: string): Order {
  const order = state().orders.find((o) => o.id === id);
  if (!order) throw new DbError("ORDER_NOT_FOUND", "ORDER_NOT_FOUND");
  return order;
}

/** Catatan pesanan hasil invoice; lokasi yang diminta ikut dicatat (sama seperti SQL). */
function catatanPesanan(invoice: Invoice): string {
  const dasar = `[${jakartaDate()}] Dari invoice ${invoice.invoice_no} (${invoice.paket_nama})`;
  return invoice.lokasi?.trim() ? `${dasar}\nLokasi diminta: ${invoice.lokasi.trim()}` : dasar;
}

/** 4 karakter hex acak untuk nomor invoice/orders. */
function kodeAcak(): string {
  return Math.floor(Math.random() * 0xffff)
    .toString(16)
    .toUpperCase()
    .padStart(4, "0");
}

function jakartaDate(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date());
}

export function createMemoryRepo(): Repo {
  return {
    async listAccounts() {
      return clone([...state().accounts].sort(byCreatedDesc));
    },
    async getAccount(id) {
      return clone(state().accounts.find((a) => a.id === id) ?? null);
    },
    async findAccountByApiKey(apiKey) {
      return clone(state().accounts.find((a) => a.api_key === apiKey) ?? null);
    },
    async createAccount(input) {
      if (state().accounts.some((a) => a.api_key === input.api_key)) {
        throw new DbError("DUPLICATE", "api_key sudah ada");
      }
      const account: WebshareAccount = {
        id: randomUUID(),
        status: "available",
        created_at: new Date().toISOString(),
        rotating_enabled: false,
        rotating_reserve_gb: null,
        proxy_type: null,
        proxy_subtype: null,
        proxy_count: null,
        bandwidth_limit_gb: null,
        plan_synced_at: null,
        ...input,
      };
      state().accounts.push(account);
      return clone(account);
    },
    async updateAccount(id, patch) {
      const account = state().accounts.find((a) => a.id === id);
      if (!account) return;
      if (patch.api_key && state().accounts.some((a) => a.id !== id && a.api_key === patch.api_key)) {
        throw new DbError("DUPLICATE", "api_key sudah ada");
      }
      Object.assign(account, patch);
    },
    async deleteAccount(id) {
      if (state().orders.some((o) => o.account_id === id)) {
        throw new DbError("UNKNOWN", "akun masih tertaut");
      }
      state().accounts = state().accounts.filter((a) => a.id !== id);
    },

    async listOrders() {
      return clone([...state().orders].sort(byCreatedDesc));
    },
    async getOrder(id) {
      return clone(state().orders.find((o) => o.id === id) ?? null);
    },
    async getOrderByNo(orderNo) {
      return clone(state().orders.find((o) => o.shopee_order_no === orderNo) ?? null);
    },
    async getOrderByApiKey(apiKey) {
      return clone(state().orders.find((o) => o.api_key === apiKey) ?? null);
    },
    async createRotatingOrder(input) {
      const s = state();
      if (s.orders.some((o) => o.shopee_order_no === input.shopee_order_no)) {
        throw new DbError("DUPLICATE", "nomor pesanan sudah ada");
      }
      const order: Order = {
        id: randomUUID(),
        order_type: "rotating",
        account_id: null,
        replace_quota: 0,
        replace_used: 0,
        replace_lock_until: null,
        is_active: true,
        created_at: new Date().toISOString(),
        customer_id: null,
        claimed_at: null,
        claim_code: null,
        claim_code_expires_at: null,
        wa_number: null,
        ...input,
      };
      s.orders.push(order);
      return clone(order);
    },
    async createOrder(input) {
      const s = state();
      const account = s.accounts.find((a) => a.id === input.account_id);
      if (!account || account.status !== "available") {
        throw new DbError("ACCOUNT_NOT_AVAILABLE", "ACCOUNT_NOT_AVAILABLE");
      }
      if (s.orders.some((o) => o.shopee_order_no === input.shopee_order_no)) {
        throw new DbError("DUPLICATE", "nomor pesanan sudah ada");
      }
      const order: Order = {
        id: randomUUID(),
        order_type: "static",
        api_key: null,
        rate_per_minute: 60,
        replace_used: 0,
        replace_lock_until: null,
        is_active: true,
        created_at: new Date().toISOString(),
        customer_id: null,
        claimed_at: null,
        claim_code: null,
        claim_code_expires_at: null,
        wa_number: null,
        ...input,
      };
      account.status = "assigned";
      s.orders.push(order);
      return clone(order);
    },
    async createStaticPoolOrder(input) {
      const s = state();
      if (s.orders.some((o) => o.shopee_order_no === input.shopee_order_no)) {
        throw new DbError("DUPLICATE", "nomor pesanan sudah ada");
      }
      const { slots, ...fields } = input;
      const now = new Date().toISOString();
      const order: Order = {
        id: randomUUID(),
        order_type: "static_pool",
        account_id: null,
        replace_used: 0,
        replace_lock_until: null,
        is_active: true,
        created_at: now,
        customer_id: null,
        claimed_at: null,
        claim_code: null,
        claim_code_expires_at: null,
        wa_number: fields.wa_number ?? null,
        rotating_bytes_used: 0,
        ...fields,
      };
      s.orders.push(order);
      s.staticPoolSlots ??= [];
      for (const slot of slots) {
        s.staticPoolSlots.push({
          id: randomUUID(),
          order_id: order.id,
          updated_at: now,
          ...slot,
        });
      }
      return clone(order);
    },
    async listStaticPoolSlots(orderId) {
      const slots = (state().staticPoolSlots ?? [])
        .filter((slot) => slot.order_id === orderId)
        .sort((a, b) => a.slot_index - b.slot_index);
      return clone(slots);
    },
    async getStaticPoolSlot(orderId, slotIndex) {
      const slot = (state().staticPoolSlots ?? []).find(
        (item) => item.order_id === orderId && item.slot_index === slotIndex,
      );
      return clone(slot ?? null);
    },
    async updateStaticPoolSlot(slotId, patch) {
      const slot = (state().staticPoolSlots ?? []).find((item) => item.id === slotId);
      if (!slot) throw new DbError("UNKNOWN", "slot tidak ditemukan");
      Object.assign(slot, patch, { updated_at: new Date().toISOString() });
      return clone(slot);
    },
    async countStaticPoolSlotsByOrder() {
      const counts: Record<string, number> = {};
      for (const slot of state().staticPoolSlots ?? []) {
        counts[slot.order_id] = (counts[slot.order_id] ?? 0) + 1;
      }
      return counts;
    },
    async updateOrder(id, patch) {
      const order = findOrder(id);
      if (
        patch.shopee_order_no &&
        state().orders.some((o) => o.id !== id && o.shopee_order_no === patch.shopee_order_no)
      ) {
        throw new DbError("DUPLICATE", "nomor pesanan sudah ada");
      }
      Object.assign(order, patch);
    },
    async setOrderAccount(orderId, accountId) {
      const s = state();
      const order = findOrder(orderId);
      const oldId = order.account_id;
      if (oldId === accountId) return;
      if (accountId) {
        const next = s.accounts.find((a) => a.id === accountId);
        if (!next || next.status !== "available") {
          throw new DbError("ACCOUNT_NOT_AVAILABLE", "ACCOUNT_NOT_AVAILABLE");
        }
        next.status = "assigned";
      }
      order.account_id = accountId;
      const old = s.accounts.find((a) => a.id === oldId);
      if (old && old.status === "assigned") old.status = "available";
    },
    async extendOrder(orderId, days, newOrderNo) {
      const order = findOrder(orderId);
      if (
        newOrderNo &&
        newOrderNo !== order.shopee_order_no &&
        state().orders.some((o) => o.shopee_order_no === newOrderNo)
      ) {
        throw new DbError("DUPLICATE", "nomor pesanan sudah ada");
      }
      let note = `[${jakartaDate()}] Diperpanjang ${days} hari`;
      if (newOrderNo && newOrderNo !== order.shopee_order_no) {
        note += `. Nomor pesanan lama: ${order.shopee_order_no}`;
        order.shopee_order_no = newOrderNo;
      }
      order.expires_at = new Date(Date.now() + days * DAY).toISOString();
      order.catatan = order.catatan ? `${order.catatan}\n${note}` : note;
      return clone(order);
    },
    async meterRotatingTraffic(input) {
      const s = state();
      const order = s.orders.find((item) => item.id === input.orderId);
      if (!order?.rotating_bandwidth_gb) return 0;
      const sessions = (s.rotatingMeter ??= new Map());
      const session = sessions.get(input.sessionId) ?? { orderId: order.id, granted: 0, closed: false };
      if (session.orderId !== order.id || session.closed) return 0;
      const used = order.rotating_bytes_used ?? 0;
      if (input.close) {
        if (input.bytes < 0 || input.bytes > session.granted) return 0;
        order.rotating_bytes_used = used - (session.granted - input.bytes);
        sessions.set(input.sessionId, { ...session, closed: true });
        return 0;
      }
      if (input.apiKey !== order.api_key || !order.is_active || Date.parse(order.expires_at) <= Date.now()
          || input.bytes < 1 || input.bytes > 2_000_000) return 0;
      const grant = Math.min(input.bytes, order.rotating_bandwidth_gb * 1_000_000_000 - used);
      if (grant <= 0) return 0;
      order.rotating_bytes_used = used + grant;
      sessions.set(input.sessionId, { ...session, granted: session.granted + grant });
      return grant;
    },

    async tryStartReplace(orderId, lockSeconds) {
      const order = state().orders.find((o) => o.id === orderId);
      const now = Date.now();
      if (
        !order ||
        !order.is_active ||
        !order.account_id ||
        new Date(order.expires_at).getTime() <= now ||
        order.replace_used >= order.replace_quota ||
        (order.replace_lock_until && new Date(order.replace_lock_until).getTime() >= now)
      ) {
        return false;
      }
      order.replace_used += 1;
      order.replace_lock_until = new Date(now + lockSeconds * 1000).toISOString();
      return true;
    },
    async releaseReplaceLock(orderId, rollback) {
      const order = state().orders.find((o) => o.id === orderId);
      if (!order) return;
      order.replace_lock_until = null;
      if (rollback) order.replace_used = Math.max(order.replace_used - 1, 0);
    },
    async decrementReplaceUsed(orderId) {
      const order = state().orders.find((o) => o.id === orderId);
      if (order) order.replace_used = Math.max(order.replace_used - 1, 0);
    },

    async insertReplaceLog(input) {
      const log: ReplaceLog = { id: randomUUID(), created_at: new Date().toISOString(), ...input };
      state().logs.push(log);
      return clone(log);
    },
    async listReplaceLogs(orderId, limit) {
      return clone(
        state()
          .logs.filter((l) => l.order_id === orderId)
          .sort(byCreatedDesc)
          .slice(0, limit),
      );
    },
    async listPendingReplaceLogs(orderId) {
      return clone(state().logs.filter((l) => l.order_id === orderId && l.status === "pending"));
    },
    async resolvePendingLog(logId, status, error) {
      const log = state().logs.find((l) => l.id === logId);
      if (!log || log.status !== "pending") return false;
      log.status = status;
      log.error = error;
      return true;
    },

    async listCustomers() {
      return clone([...state().customers].sort(byCreatedDesc));
    },
    async getCustomer(id) {
      return clone(state().customers.find((c) => c.id === id) ?? null);
    },
    async getCustomerByWa(waNumber) {
      return clone(state().customers.find((c) => c.wa_number === waNumber) ?? null);
    },
    async createCustomer(input) {
      const s = state();
      if (s.customers.some((c) => c.wa_number === input.wa_number)) {
        throw new DbError("DUPLICATE", "nomor WhatsApp sudah terdaftar");
      }
      const customer: Customer = {
        id: randomUUID(),
        session_version: 1,
        is_blocked: false,
        created_at: new Date().toISOString(),
        last_login_at: null,
        ...input,
      };
      s.customers.push(customer);
      return clone(customer);
    },
    async updateCustomer(id, patch) {
      const customer = state().customers.find((c) => c.id === id);
      if (customer) Object.assign(customer, patch);
    },
    async listOrdersByCustomer(customerId) {
      return clone(
        state()
          .orders.filter((o) => o.customer_id === customerId)
          .sort((a, b) => b.expires_at.localeCompare(a.expires_at)),
      );
    },
    async claimOrder(code, customerId) {
      const order = state().orders.find((o) => o.claim_code === code);
      if (!order) throw new DbError("CLAIM_CODE_INVALID", "CLAIM_CODE_INVALID");
      if (order.customer_id) throw new DbError("ALREADY_CLAIMED", "ALREADY_CLAIMED");
      if (order.claim_code_expires_at && new Date(order.claim_code_expires_at).getTime() < Date.now()) {
        throw new DbError("CLAIM_CODE_EXPIRED", "CLAIM_CODE_EXPIRED");
      }
      order.customer_id = customerId;
      order.claimed_at = new Date().toISOString();
      order.claim_code = null;
      order.claim_code_expires_at = null;
      const note = `[${jakartaDate()}] Diklaim oleh akun customer`;
      order.catatan = order.catatan ? `${order.catatan}\n${note}` : note;
      return clone(order);
    },

    async listInvoices() {
      return clone([...state().invoices].sort(byCreatedDesc));
    },
    async getInvoice(id) {
      return clone(state().invoices.find((i) => i.id === id) ?? null);
    },
    async getInvoiceByNoForCustomer(invoiceNo, customerId) {
      const inv = state().invoices.find((i) => i.invoice_no === invoiceNo && i.customer_id === customerId);
      return clone(inv ?? null);
    },
    async getInvoiceByNo(invoiceNo) {
      return clone(state().invoices.find((i) => i.invoice_no === invoiceNo) ?? null);
    },
    async listInvoicesByCustomer(customerId) {
      return clone(state().invoices.filter((i) => i.customer_id === customerId).sort(byCreatedDesc));
    },
    async createInvoice(input) {
      const s = state();
      const aktif = s.invoices.filter((i) => i.customer_id === input.customer_id && AKTIF.includes(i.status));
      if (aktif.length >= input.maksAktif) throw new DbError("TOO_MANY_INVOICES", "TOO_MANY_INVOICES");

      if (input.jenis === "perpanjangan") {
        const order = s.orders.find((o) => o.id === input.extend_order_id);
        if (!order || order.customer_id !== input.customer_id) {
          throw new DbError("ORDER_NOT_FOUND", "ORDER_NOT_FOUND");
        }
        const sudahAda = s.invoices.some(
          (i) => i.extend_order_id === input.extend_order_id && AKTIF.includes(i.status),
        );
        if (sudahAda) throw new DbError("DUPLICATE", "invoice perpanjangan sudah ada");
      }

      // Nominal unik di antara invoice yang masih menunggu (meniru index parsial di SQL).
      const terpakai = new Set(s.invoices.filter((i) => AKTIF.includes(i.status)).map((i) => i.total_rp));
      let kodeUnik = 0;
      for (let coba = 0; coba < 50 && kodeUnik === 0; coba++) {
        const kandidat = 1 + Math.floor(Math.random() * 999);
        if (!terpakai.has(input.harga_rp + kandidat)) kodeUnik = kandidat;
      }
      if (kodeUnik === 0) throw new DbError("AMOUNT_COLLISION", "AMOUNT_COLLISION");

      const invoice: Invoice = {
        id: randomUUID(),
        invoice_no: `INV-${jakartaDate().replace(/-/g, "")}-${kodeAcak()}`,
        customer_id: input.customer_id,
        jenis: input.jenis,
        produk: input.produk,
        paket_sku: input.paket_sku,
        paket_nama: input.paket_nama,
        kategori: input.kategori,
        ip: input.ip,
        bandwidth_gb: input.bandwidth_gb,
        masa_aktif_hari: input.masa_aktif_hari,
        harga_rp: input.harga_rp,
        rate_per_minute: input.rate_per_minute,
        lokasi: input.lokasi,
        kode_unik: kodeUnik,
        total_rp: input.harga_rp + kodeUnik,
        metode: input.metode,
        status: "menunggu_bayar",
        extend_order_id: input.extend_order_id,
        order_id: null,
        expires_at: new Date(Date.now() + input.ttlJam * 3_600_000).toISOString(),
        created_at: new Date().toISOString(),
        paid_claimed_at: null,
        approved_at: null,
        rejected_at: null,
        expired_at: null,
        canceled_at: null,
        catatan_customer: input.catatan,
        catatan_admin: null,
        alasan_tolak: null,
        tripay_reference: null,
        tripay_checkout_url: null,
        tripay_paid_at: null,
      };
      s.invoices.push(invoice);
      return clone(invoice);
    },
    async markInvoicePaid(invoiceId, customerId, catatan) {
      const invoice = state().invoices.find((i) => i.id === invoiceId && i.customer_id === customerId);
      if (!invoice) throw new DbError("INVOICE_NOT_FOUND", "INVOICE_NOT_FOUND");
      if (invoice.status === "menunggu_verifikasi") return false;
      if (invoice.status !== "menunggu_bayar") throw new DbError("INVOICE_STATUS_INVALID", "INVOICE_STATUS_INVALID");
      invoice.status = "menunggu_verifikasi";
      invoice.paid_claimed_at = new Date().toISOString();
      if (catatan?.trim()) invoice.catatan_customer = catatan.trim();
      return true;
    },
    async setInvoiceTripay(invoiceId, reference, checkoutUrl) {
      const invoice = state().invoices.find((i) => i.id === invoiceId);
      if (!invoice || invoice.status !== "menunggu_bayar" || invoice.tripay_reference) return false;
      invoice.tripay_reference = reference;
      invoice.tripay_checkout_url = checkoutUrl;
      return true;
    },
    async markInvoicePaidTripay(reference, merchantRef) {
      const invoice = state().invoices.find((i) => i.invoice_no === merchantRef);
      if (!invoice) throw new DbError("INVOICE_NOT_FOUND", "INVOICE_NOT_FOUND");
      if (invoice.tripay_reference && invoice.tripay_reference !== reference) {
        throw new DbError("INVOICE_STATUS_INVALID", "INVOICE_STATUS_INVALID");
      }
      if (invoice.status === "disetujui") return clone(invoice);
      if (invoice.status === "ditolak" || invoice.status === "dibatalkan") {
        throw new DbError("INVOICE_STATUS_INVALID", "INVOICE_STATUS_INVALID");
      }
      const sekarang = new Date().toISOString();
      invoice.status = "menunggu_verifikasi";
      invoice.tripay_reference = reference;
      invoice.tripay_paid_at ??= sekarang;
      invoice.paid_claimed_at ??= sekarang;
      return clone(invoice);
    },
    async cancelInvoice(invoiceId, customerId) {
      const invoice = state().invoices.find((i) => i.id === invoiceId && i.customer_id === customerId);
      if (!invoice || invoice.status !== "menunggu_bayar") {
        throw new DbError("INVOICE_STATUS_INVALID", "INVOICE_STATUS_INVALID");
      }
      invoice.status = "dibatalkan";
      invoice.canceled_at = new Date().toISOString();
    },
    async approveInvoice(invoiceId, accountId, expiresAt, replaceQuota, catatan) {
      const s = state();
      const invoice = s.invoices.find((i) => i.id === invoiceId);
      if (!invoice) throw new DbError("INVOICE_NOT_FOUND", "INVOICE_NOT_FOUND");
      if (!["menunggu_bayar", "menunggu_verifikasi", "kedaluwarsa"].includes(invoice.status)) {
        throw new DbError("INVOICE_STATUS_INVALID", "INVOICE_STATUS_INVALID");
      }
      const customer = s.customers.find((c) => c.id === invoice.customer_id);
      const catatanBersih = catatan?.trim() ? catatan.trim() : null;

      let order: Order;
      if (invoice.jenis === "perpanjangan") {
        const target = s.orders.find((o) => o.id === invoice.extend_order_id);
        if (!target) throw new DbError("ORDER_NOT_FOUND", "ORDER_NOT_FOUND");
        const dasar = Math.max(new Date(target.expires_at).getTime(), Date.now());
        target.expires_at = new Date(dasar + invoice.masa_aktif_hari * DAY).toISOString();
        const note = `[${jakartaDate()}] Diperpanjang ${invoice.masa_aktif_hari} hari dari invoice ${invoice.invoice_no}`;
        target.catatan = target.catatan ? `${target.catatan}\n${note}` : note;
        order = target;
      } else if (invoice.produk === "rotating") {
        // Pool gabungan: tanpa akun, tanpa kuota replace, wajib punya api_key.
        const note = catatanPesanan(invoice);
        order = {
          id: randomUUID(),
          shopee_order_no: `DMP-${jakartaDate().replace(/-/g, "")}-${kodeAcak()}`,
          order_type: "rotating",
          api_key: `dmr_${randomUUID().replace(/-/g, "")}`,
          rate_per_minute: invoice.rate_per_minute ?? 60,
          account_id: null,
          nama_customer: customer?.nama ?? null,
          expires_at: expiresAt,
          replace_quota: 0,
          replace_used: 0,
          replace_lock_until: null,
          is_active: true,
          catatan: catatanBersih ? `${note}
${catatanBersih}` : note,
          created_at: new Date().toISOString(),
          customer_id: invoice.customer_id,
          claimed_at: new Date().toISOString(),
          claim_code: null,
          claim_code_expires_at: null,
          wa_number: customer?.wa_number ?? null,
        };
        s.orders.push(order);
      } else {
        const account = s.accounts.find((a) => a.id === accountId);
        if (!account || account.status !== "available") {
          throw new DbError("ACCOUNT_NOT_AVAILABLE", "ACCOUNT_NOT_AVAILABLE");
        }
        account.status = "assigned";
        const note = catatanPesanan(invoice);
        order = {
          id: randomUUID(),
          shopee_order_no: `DMP-${jakartaDate().replace(/-/g, "")}-${kodeAcak()}`,
          order_type: "static",
          api_key: null,
          rate_per_minute: 60,
          account_id: account.id,
          nama_customer: customer?.nama ?? null,
          expires_at: expiresAt,
          replace_quota: replaceQuota,
          replace_used: 0,
          replace_lock_until: null,
          is_active: true,
          catatan: catatanBersih ? `${note}\n${catatanBersih}` : note,
          created_at: new Date().toISOString(),
          customer_id: invoice.customer_id,
          claimed_at: new Date().toISOString(),
          claim_code: null,
          claim_code_expires_at: null,
          wa_number: customer?.wa_number ?? null,
        };
        s.orders.push(order);
      }

      invoice.status = "disetujui";
      invoice.approved_at = new Date().toISOString();
      invoice.order_id = order.id;
      invoice.catatan_admin = catatanBersih;
      return clone(order);
    },
    async rejectInvoice(invoiceId, alasan) {
      const invoice = state().invoices.find((i) => i.id === invoiceId);
      if (!invoice || !["menunggu_bayar", "menunggu_verifikasi", "kedaluwarsa"].includes(invoice.status)) {
        throw new DbError("INVOICE_STATUS_INVALID", "INVOICE_STATUS_INVALID");
      }
      invoice.status = "ditolak";
      invoice.rejected_at = new Date().toISOString();
      invoice.alasan_tolak = alasan;
    },
    async expireInvoice(invoiceId) {
      const invoice = state().invoices.find((i) => i.id === invoiceId);
      if (!invoice || !AKTIF.includes(invoice.status)) {
        throw new DbError("INVOICE_STATUS_INVALID", "INVOICE_STATUS_INVALID");
      }
      invoice.status = "kedaluwarsa";
      invoice.expired_at = new Date().toISOString();
    },
    async expireDueInvoices() {
      const sekarang = Date.now();
      const kena: string[] = [];
      for (const invoice of state().invoices) {
        if (invoice.status === "menunggu_bayar" && new Date(invoice.expires_at).getTime() < sekarang) {
          invoice.status = "kedaluwarsa";
          invoice.expired_at = new Date().toISOString();
          kena.push(invoice.invoice_no);
        }
      }
      return kena;
    },

    async insertWaMessage(input) {
      const s = state();
      if (input.status === "sent" && input.order_id && input.template !== "manual") {
        const sudah = s.waMessages.some(
          (m) => m.order_id === input.order_id && m.template === input.template && m.status === "sent",
        );
        if (sudah) throw new DbError("DUPLICATE", "pesan sudah pernah dikirim");
      }
      const message: WaMessage = { id: randomUUID(), created_at: new Date().toISOString(), ...input };
      s.waMessages.push(message);
      return clone(message);
    },
    async listWaMessages(limit) {
      return clone([...state().waMessages].sort(byCreatedDesc).slice(0, limit));
    },
    async waMessageSent(orderId, template) {
      return state().waMessages.some(
        (m) => m.order_id === orderId && m.template === template && m.status === "sent",
      );
    },

    async rateLimitHit(key, windowSeconds) {
      const now = Date.now();
      const entry = state().rate.get(key);
      if (!entry || entry.expiresAt < now) {
        state().rate.set(key, { count: 1, expiresAt: now + windowSeconds * 1000 });
        return 1;
      }
      entry.count += 1;
      return entry.count;
    },
    async rateLimitPeek(key) {
      const entry = state().rate.get(key);
      return entry && entry.expiresAt >= Date.now() ? entry.count : 0;
    },

    async cacheGet<T>(key: string) {
      const entry = state().cache.get(key);
      if (!entry || entry.expiresAt < Date.now()) return null;
      return clone(entry.value) as T;
    },
    async cacheSet(key, value, ttlSeconds) {
      state().cache.set(key, { value: clone(value), expiresAt: Date.now() + ttlSeconds * 1000 });
    },
    async cacheDelete(key) {
      state().cache.delete(key);
    },

    async listPriceOverrides() {
      const map = state().priceOverrides;
      return map ? Object.fromEntries(map.entries()) : {};
    },
    async savePriceOverrides(updates, deletes) {
      const s = state();
      s.priceOverrides ??= new Map();
      for (const u of updates) s.priceOverrides.set(u.sku, u.harga_rp);
      for (const sku of deletes) s.priceOverrides.delete(sku);
    },
  };
}
