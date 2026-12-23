import "server-only";
import { cached, invalidate } from "../cache";
import { db, type NewStaticPoolSlotInput, type Order, type StaticPoolSlot, type WebshareAccount } from "../db";
import { kategoriAkun } from "../stok-match";
import { getSubscriptionStatus } from "../webshare";
import { getBandwidth, getProxies } from "./proxy-data";
import { checkProxyHealth, type PoolProxy } from "./rotating";

/*
 * Pool Static Datacenter:
 * - Mengambil proxy dari SEMUA akun Datacenter aktif & sehat (bukan disabled,
 *   bukan free plan), TANPA batas sisa < 7 hari.
 * - Prioritas diambil dari akun dengan sisa masa aktif terlama & sisa bandwidth terbesar.
 * - Setiap akun diuji bandwidth + throttled + live proxy health probe.
 * - Jika suatu slot IP mati (akun sumber expired/limit/402), gateway otomatis
 *   failover ke IP sehat lain di region yang sama lalu menyimpannya ke DB.
 */

export interface StaticPoolProxy extends PoolProxy {
  expiresAt: number;
  remainingGb: number;
}

export interface StaticDatacenterPool {
  proxies: StaticPoolProxy[];
  accountsChecked: number;
  accountsIncluded: number;
  builtAt: number;
}

export interface StaticPoolInventory {
  totalProxies: number;
  accountsChecked: number;
  accountsIncluded: number;
  countries: { code: string; count: number }[];
  builtAt: string;
}

const STATIC_POOL_KEY = "static:dc:pool:v1";
const STATIC_POOL_TTL = 120;
const CONCURRENCY = 5;

async function collectStaticAccount(
  account: WebshareAccount,
  refresh: boolean,
): Promise<StaticPoolProxy[]> {
  let expiresAt: number;
  let throttled: boolean;
  try {
    const sub = await getSubscriptionStatus(account.api_key);
    expiresAt = sub.expiresAt;
    throttled = sub.throttled;
  } catch {
    return [];
  }

  if (expiresAt <= Date.now() || throttled) return [];

  let remainingGb = Infinity;
  try {
    const { usage } = await getBandwidth(account, { refresh });
    if (usage.throttled) return [];
    if (usage.limitGb > 0) {
      const reserve = account.rotating_reserve_gb ?? 0;
      const safetyBuffer = reserve > 0 ? reserve : Math.min(2, usage.limitGb * 0.02);
      remainingGb = usage.limitGb - usage.usedGb;
      if (usage.usedGb >= usage.limitGb - safetyBuffer) return [];
    }
  } catch {
    return [];
  }

  try {
    const source = await getProxies(account);
    const valid = source.filter((p) => p.valid);
    if (valid.length === 0) return [];

    const sample: PoolProxy = {
      ip: valid[0].proxy_address,
      port: valid[0].port,
      username: valid[0].username,
      password: valid[0].password,
      country: valid[0].country_code,
      accountId: account.id,
      accountLabel: account.label,
    };
    const health = await checkProxyHealth(account.id, sample, refresh);
    if (!health.ok) return [];

    return valid.map((proxy) => ({
      ip: proxy.proxy_address,
      port: proxy.port,
      username: proxy.username,
      password: proxy.password,
      country: (proxy.country_code ?? "ZZ").toUpperCase(),
      accountId: account.id,
      accountLabel: account.label,
      expiresAt,
      remainingGb: Number.isFinite(remainingGb) ? remainingGb : 100_000,
    }));
  } catch {
    return [];
  }
}

async function buildStaticDatacenterPool(refresh: boolean): Promise<StaticDatacenterPool> {
  const candidates = (await db().listAccounts()).filter(
    (account) =>
      account.status !== "disabled"
      && kategoriAkun(account) === "datacenter"
      && (account.proxy_type ?? "").toLowerCase() !== "free",
  );

  const proxies: StaticPoolProxy[] = [];
  let accountsIncluded = 0;
  let cursor = 0;

  async function worker() {
    while (cursor < candidates.length) {
      const account = candidates[cursor++];
      const list = await collectStaticAccount(account, refresh);
      if (list.length > 0) {
        accountsIncluded += 1;
        proxies.push(...list);
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, candidates.length) }, worker));

  // Prioritas: sisa masa aktif terlama, lalu sisa bandwidth terbesar.
  proxies.sort((a, b) => b.expiresAt - a.expiresAt || b.remainingGb - a.remainingGb);
  return {
    proxies,
    accountsChecked: candidates.length,
    accountsIncluded,
    builtAt: Date.now(),
  };
}

export async function getStaticDatacenterPool(options: { fresh?: boolean } = {}): Promise<StaticDatacenterPool> {
  const { value } = await cached(
    STATIC_POOL_KEY,
    STATIC_POOL_TTL,
    () => buildStaticDatacenterPool(Boolean(options.fresh)),
    options.fresh ? { maxAgeSeconds: 10 } : {},
  );
  const now = Date.now();
  const alive = value.proxies.filter((p) => p.expiresAt > now);
  return alive.length === value.proxies.length ? value : { ...value, proxies: alive };
}

export async function invalidateStaticDatacenterPool(): Promise<void> {
  await invalidate(STATIC_POOL_KEY);
}

export function staticPoolCountries(pool: StaticDatacenterPool): { code: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const proxy of pool.proxies) {
    const code = (proxy.country ?? "").toUpperCase();
    if (!code || code === "ZZ") continue;
    counts.set(code, (counts.get(code) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([code, count]) => ({ code, count }))
    .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
}

export async function getStaticDatacenterInventory(options: { fresh?: boolean } = {}): Promise<StaticPoolInventory> {
  const pool = await getStaticDatacenterPool(options);
  return {
    totalProxies: pool.proxies.length,
    accountsChecked: pool.accountsChecked,
    accountsIncluded: pool.accountsIncluded,
    countries: staticPoolCountries(pool),
    builtAt: new Date(pool.builtAt).toISOString(),
  };
}

export interface RegionAllocationRequest {
  /** Kode negara 2 huruf (mis. "SG", "US") atau "ANY" untuk acak. */
  country: string;
  count: number;
}

/**
 * Pilih IP static unik dari pool Datacenter sehat sesuai permintaan region & jumlah IP.
 * Memprioritaskan akun dengan sisa masa aktif terlama dan tidak menduplikasi IP dalam satu pesanan.
 */
export function allocateStaticPoolSlots(
  pool: StaticDatacenterPool,
  requests: RegionAllocationRequest[],
): { ok: true; slots: NewStaticPoolSlotInput[] } | { ok: false; error: string } {
  const used = new Set<string>();
  const allocated: NewStaticPoolSlotInput[] = [];
  let slotIndex = 1;

  // Proses permintaan negara spesifik dulu, baru ANY, supaya ANY tidak menghabiskan negara yang diminta.
  const ordered = [
    ...requests.filter((r) => r.country !== "ANY"),
    ...requests.filter((r) => r.country === "ANY"),
  ];

  for (const req of ordered) {
    const code = req.country.toUpperCase();
    const matching = pool.proxies.filter((p) => {
      const key = `${p.ip}:${p.port}`;
      if (used.has(key)) return false;
      return code === "ANY" ? true : (p.country ?? "").toUpperCase() === code;
    });

    if (matching.length < req.count) {
      return {
        ok: false,
        error:
          code === "ANY"
            ? `Stok IP sehat di pool tidak cukup: diminta ${req.count} IP, tersisa ${matching.length} IP.`
            : `Stok IP sehat untuk region ${code} tidak cukup: diminta ${req.count} IP, tersedia ${matching.length} IP.`,
      };
    }

    for (let i = 0; i < req.count; i++) {
      const picked = matching[i];
      used.add(`${picked.ip}:${picked.port}`);
      allocated.push({
        slot_index: slotIndex++,
        country_code: (picked.country ?? (code === "ANY" ? "US" : code)).toUpperCase(),
        account_id: picked.accountId,
        proxy_ip: picked.ip,
        proxy_port: picked.port,
        proxy_user: picked.username,
        proxy_pass: picked.password,
      });
    }
  }

  return { ok: true, slots: allocated };
}

/** Format username gateway untuk satu slot static pool (mis. `dmproxy-SG-slot-1`). */
export function staticSlotUsername(slot: Pick<StaticPoolSlot, "slot_index" | "country_code">): string {
  const code = /^[A-Z]{2}$/.test(slot.country_code.toUpperCase()) ? slot.country_code.toUpperCase() : "";
  return code ? `dmproxy-${code}-slot-${slot.slot_index}` : `dmproxy-slot-${slot.slot_index}`;
}

/**
 * Ambil upstream untuk satu slot static_pool.
 * Jika akun/IP sumber masih sehat di pool → kembalikan IP yang sama (tetap static).
 * Jika akun/IP sumber sudah expired/limit/mati → otomatis failover ke IP sehat lain
 * di region yang sama (atau fallback ke datacenter sehat lain) dan simpan ke DB.
 */
export async function resolveHealthyStaticSlot(
  order: Order,
  slotIndex: number,
): Promise<
  | { ok: true; slot: StaticPoolSlot; expiresAt: number }
  | { ok: false; status: number; error: string }
> {
  const repo = db();
  const slot = await repo.getStaticPoolSlot(order.id, slotIndex);
  if (!slot) return { ok: false, status: 404, error: `Proxy slot #${slotIndex} not found` };

  const pool = await getStaticDatacenterPool();
  const aliveCurrent = pool.proxies.find((p) => p.ip === slot.proxy_ip && p.port === slot.proxy_port);
  if (aliveCurrent) {
    // Jika kredensial akun sumber sempat diganti, sinkronkan diam-diam.
    if (aliveCurrent.username !== slot.proxy_user || aliveCurrent.password !== slot.proxy_pass) {
      const updated = await repo.updateStaticPoolSlot(slot.id, {
        proxy_user: aliveCurrent.username,
        proxy_pass: aliveCurrent.password,
      });
      return { ok: true, slot: updated, expiresAt: Math.min(Date.parse(order.expires_at), aliveCurrent.expiresAt) };
    }
    return { ok: true, slot, expiresAt: Math.min(Date.parse(order.expires_at), aliveCurrent.expiresAt) };
  }

  // Auto-failover: cari IP sehat lain di region yang sama yang belum dipakai slot lain di order ini.
  const siblings = await repo.listStaticPoolSlots(order.id);
  const usedKeys = new Set(siblings.map((s) => `${s.proxy_ip}:${s.proxy_port}`));
  const targetCountry = slot.country_code.toUpperCase();

  const replacement =
    pool.proxies.find((p) => (p.country ?? "").toUpperCase() === targetCountry && !usedKeys.has(`${p.ip}:${p.port}`))
    ?? pool.proxies.find((p) => (p.country ?? "").toUpperCase() === targetCountry)
    ?? pool.proxies.find((p) => !usedKeys.has(`${p.ip}:${p.port}`))
    ?? pool.proxies[0];

  if (!replacement) {
    return { ok: false, status: 503, error: "No healthy datacenter proxy available for failover right now" };
  }

  const updated = await repo.updateStaticPoolSlot(slot.id, {
    country_code: (replacement.country ?? targetCountry).toUpperCase(),
    account_id: replacement.accountId,
    proxy_ip: replacement.ip,
    proxy_port: replacement.port,
    proxy_user: replacement.username,
    proxy_pass: replacement.password,
  });

  return { ok: true, slot: updated, expiresAt: Math.min(Date.parse(order.expires_at), replacement.expiresAt) };
}

/** Ganti satu slot secara manual oleh customer (fitur Replace IP). */
export async function replaceStaticPoolSlot(
  order: Order,
  slotIndex: number,
  targetCountry: string,
): Promise<
  | { ok: true; order: Order; slot: StaticPoolSlot }
  | { ok: false; status: number; error: string }
> {
  const repo = db();
  const slot = await repo.getStaticPoolSlot(order.id, slotIndex);
  if (!slot) return { ok: false, status: 404, error: "Slot proxy tidak ditemukan pada pesanan ini." };

  const pool = await getStaticDatacenterPool({ fresh: true });
  const siblings = await repo.listStaticPoolSlots(order.id);
  const usedKeys = new Set(siblings.map((s) => `${s.proxy_ip}:${s.proxy_port}`));
  const code = targetCountry.toUpperCase();

  const candidate =
    pool.proxies.find(
      (p) => !usedKeys.has(`${p.ip}:${p.port}`) && (code === "ANY" || (p.country ?? "").toUpperCase() === code),
    )
    ?? pool.proxies.find(
      (p) => `${p.ip}:${p.port}` !== `${slot.proxy_ip}:${slot.proxy_port}` && (code === "ANY" || (p.country ?? "").toUpperCase() === code),
    );

  if (!candidate) {
    return {
      ok: false,
      status: 503,
      error:
        code === "ANY"
          ? "Belum ada IP pengganti yang tersedia di pool saat ini."
          : `Belum ada IP pengganti sehat untuk negara ${code} saat ini.`,
    };
  }

  const started = await repo.tryStartReplace(order.id, 15);
  if (!started) {
    return { ok: false, status: 409, error: "Kuota replace habis atau masih ada proses replace yang berjalan." };
  }

  try {
    const updatedSlot = await repo.updateStaticPoolSlot(slot.id, {
      country_code: (candidate.country ?? slot.country_code).toUpperCase(),
      account_id: candidate.accountId,
      proxy_ip: candidate.ip,
      proxy_port: candidate.port,
      proxy_user: candidate.username,
      proxy_pass: candidate.password,
    });
    await repo.insertReplaceLog({
      order_id: order.id,
      old_ip: `${slot.proxy_ip} (slot #${slot.slot_index})`,
      new_country: updatedSlot.country_code,
      status: "success",
      error: null,
      replacement_id: null,
    });
    await repo.releaseReplaceLock(order.id, false);
    const latest = (await repo.getOrder(order.id)) ?? order;
    return { ok: true, order: latest, slot: updatedSlot };
  } catch (error) {
    await repo.releaseReplaceLock(order.id, true);
    throw error;
  }
}
