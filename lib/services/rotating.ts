import "server-only";
import { cached, invalidate } from "../cache";
import { db, type RotatingPoolCategory, type WebshareAccount } from "../db";
import { proxyKind } from "../plan-type";
import { kategoriAkun } from "../stok-match";
import { getSubscriptionPeriodEnd } from "../webshare";
import { getBackboneProxies, getBandwidth, getProxies } from "./proxy-data";

/*
 * Akun yang ditandai admin menyumbang proxy selama 4 hari terakhir
 * periode langganannya di Webshare.
 *
 * Pengaman bandwidth: kalau akun punya cadangan (rotating_reserve_gb), akun
 * berhenti dipakai begitu pemakaiannya melewati (limit - cadangan), supaya
 * customer statis di akun itu tidak kehabisan kuota.
 */

export interface PoolProxy {
  ip: string;
  port: number;
  username: string;
  password: string;
  country: string | null;
  accountId: string;
  accountLabel: string;
}

type PoolAccountStatus = {
  id: string;
  label: string;
  proxies: number;
} & (
  | { included: true; reason: null; expiresAt: number }
  | { included: false; reason: string }
);

export interface RotatingPool {
  proxies: PoolProxy[];
  accounts: PoolAccountStatus[];
  builtAt: number;
}

const POOL_KEY = "rotating:pool:v3";
const POOL_TTL = 60;
const CONCURRENCY = 3;
const EXPIRY_WINDOW_MS = 4 * 86_400_000;

async function collect(account: WebshareAccount, category?: RotatingPoolCategory): Promise<{ status: PoolAccountStatus; proxies: PoolProxy[] }> {
  const base = { id: account.id, label: account.label };

  function skip(reason: string) {
    return { status: { ...base, included: false as const, proxies: 0, reason }, proxies: [] };
  }

  let expiresAt: number;
  try {
    expiresAt = await getSubscriptionPeriodEnd(account.api_key);
  } catch (error) {
    console.error("[rotating] akhir periode langganan tidak terbaca", account.label, error);
    return skip("could not read subscription expiry");
  }

  const remaining = expiresAt - Date.now();
  if (remaining <= 0) return skip("subscription period ended");
  if (remaining > EXPIRY_WINDOW_MS) return skip("more than 4 days left in subscription");

  if (account.rotating_reserve_gb !== null || category) {
    try {
      const { usage } = await getBandwidth(account);
      const budget = usage.limitGb > 0 ? usage.limitGb - (account.rotating_reserve_gb ?? 0) : Infinity;
      if (usage.usedGb >= budget) {
        return skip("bandwidth reserve reached");
      }
    } catch (error) {
      console.error("[rotating] bandwidth tidak terbaca", account.label, error);
      return skip("could not read bandwidth");
    }
  }

  try {
    const backbone = category === "residential" && proxyKind(account.proxy_subtype) === "residential";
    const source = await (backbone ? getBackboneProxies(account) : getProxies(account));
    const proxies = source
      .filter((proxy) => proxy.valid)
      .map((proxy) => ({
        ip: proxy.proxy_address,
        port: proxy.port,
        username: proxy.username,
        password: proxy.password,
        country: proxy.country_code,
        accountId: account.id,
        accountLabel: account.label,
      }));
    return { status: { ...base, included: true, proxies: proxies.length, reason: null, expiresAt }, proxies };
  } catch (error) {
    console.error("[rotating] daftar proxy gagal", account.label, error);
    return skip("failed to load proxy list");
  }
}

async function buildPool(category?: RotatingPoolCategory): Promise<RotatingPool> {
  const accounts = (await db().listAccounts()).filter(
    (account) => account.rotating_enabled && account.status !== "disabled" && (!category || kategoriAkun(account) === category),
  );

  const statuses: PoolAccountStatus[] = [];
  const proxies: PoolProxy[] = [];
  let cursor = 0;

  async function worker() {
    while (cursor < accounts.length) {
      const account = accounts[cursor++];
      const result = await collect(account, category);
      statuses.push(result.status);
      proxies.push(...result.proxies);
    }
  }

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, accounts.length) }, worker));
  statuses.sort((a, b) => a.label.localeCompare(b.label));
  return { proxies, accounts: statuses, builtAt: Date.now() };
}

export async function getRotatingPool(options: { fresh?: boolean; category?: RotatingPoolCategory | null } = {}): Promise<RotatingPool> {
  const category = options.category ?? undefined;
  const key = category ? POOL_KEY + ":" + category : POOL_KEY;
  const { value: pool } = await cached(key, POOL_TTL, () => buildPool(category), options.fresh ? { maxAgeSeconds: 5 } : {});
  const now = Date.now();
  const expired = new Set<string>();
  const accounts = pool.accounts.map((account): PoolAccountStatus => {
    if (!account.included || account.expiresAt > now) return account;
    expired.add(account.id);
    return { id: account.id, label: account.label, included: false, proxies: 0, reason: "subscription period ended" };
  });
  if (expired.size === 0) return pool;
  return { ...pool, accounts, proxies: pool.proxies.filter((proxy) => !expired.has(proxy.accountId)) };
}

export async function invalidateRotatingPool(): Promise<void> {
  await Promise.all([invalidate(POOL_KEY), invalidate(POOL_KEY + ":datacenter"), invalidate(POOL_KEY + ":residential")]);
}

export function poolCountries(pool: RotatingPool): { code: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const proxy of pool.proxies) {
    const code = (proxy.country ?? "").toUpperCase();
    if (!code) continue;
    counts.set(code, (counts.get(code) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([code, count]) => ({ code, count }))
    .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
}

/** Ambil `count` proxy acak tanpa pengulangan. */
export function pickRandom(proxies: PoolProxy[], count: number): PoolProxy[] {
  if (count >= proxies.length) return [...proxies];
  const picked = new Set<number>();
  const result: PoolProxy[] = [];
  while (result.length < count) {
    const index = Math.floor(Math.random() * proxies.length);
    if (picked.has(index)) continue;
    picked.add(index);
    result.push(proxies[index]);
  }
  return result;
}
