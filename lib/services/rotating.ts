import "server-only";
import { request as httpRequest } from "node:http";
import { cached, invalidate } from "../cache";
import { db, type RotatingPoolCategory, type WebshareAccount } from "../db";
import { isTestMode } from "../env";
import { proxyKind } from "../plan-type";
import { kategoriAkun } from "../stok-match";
import { getSubscriptionStatus } from "../webshare";
import { getBackboneProxies, getBandwidth, getProxies } from "./proxy-data";

/*
 * Akun yang ditandai admin menyumbang proxy ketika sisa masa aktif
 * langganan Webshare-nya di bawah 7 hari dan masih memiliki sisa bandwidth.
 *
 * Pengaman bandwidth selalu aktif (untuk semua tipe order rotating):
 * - akun yang berstatus throttled atau sudah habis kuota bandwidth-nya selalu dilewati;
 * - kalau akun punya cadangan (rotating_reserve_gb), akun berhenti dipakai begitu
 *   pemakaiannya melewati (limit - cadangan);
 * - kalau tanpa cadangan, tetap disisakan buffer kecil (maks. 0.5 GB / 1%) untuk
 *   mengantisipasi jeda cache bandwidth 5 menit dan delay statistik Webshare.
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

export type PoolAccountStatus = {
  id: string;
  label: string;
  proxies: number;
  usedGb?: number;
  limitGb?: number;
  expiresAt?: number;
} & (
  | { included: true; reason: null; expiresAt: number }
  | { included: false; reason: string }
);

export interface RotatingPool {
  proxies: PoolProxy[];
  accounts: PoolAccountStatus[];
  builtAt: number;
}

const POOL_KEY = "rotating:pool:v5";
const POOL_TTL = 60;
const HEALTH_TTL = 5 * 60;
const PROBE_TIMEOUT_MS = 5_000;
const CONCURRENCY = 3;
export const ROTATING_EXPIRY_WINDOW_DAYS = 7;
const EXPIRY_WINDOW_MS = ROTATING_EXPIRY_WINDOW_DAYS * 86_400_000;

type ProbeResult = { ok: true } | { ok: false; reason: string };

/**
 * Uji langsung 1 koneksi ringan lewat proxy akun ke endpoint 204 Cloudflare.
 * Webshare kadang melaporkan kuota API masih tersedia & throttled=false padahal
 * server proxy-nya sudah membalas HTTP 402 (bandwidthlimit).
 */
function probeProxy(proxy: PoolProxy): Promise<ProbeResult> {
  if (isTestMode()) return Promise.resolve({ ok: true });
  const username = proxy.ip === "p.webshare.io" ? `${proxy.username}-rotate` : proxy.username;
  const auth = "Basic " + Buffer.from(`${username}:${proxy.password}`).toString("base64");

  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: ProbeResult) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    const req = httpRequest(
      {
        hostname: proxy.ip,
        port: proxy.port,
        method: "GET",
        path: "http://cp.cloudflare.com/generate_204",
        headers: {
          host: "cp.cloudflare.com",
          "proxy-authorization": auth,
          connection: "close",
        },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const reasonHeader = String(res.headers["x-webshare-reason"] ?? "").toLowerCase();
        res.destroy();
        if (status >= 200 && status < 400) {
          finish({ ok: true });
        } else if (status === 402 || reasonHeader === "bandwidthlimit") {
          finish({ ok: false, reason: "bandwidth limit reached (upstream 402)" });
        } else if (status === 407) {
          finish({ ok: false, reason: "proxy auth failed (upstream 407)" });
        } else {
          finish({ ok: false, reason: `proxy probe failed (HTTP ${status})` });
        }
      },
    );

    req.setTimeout(PROBE_TIMEOUT_MS, () => {
      req.destroy();
      finish({ ok: false, reason: "proxy probe timed out" });
    });
    req.on("error", () => finish({ ok: false, reason: "proxy probe connection failed" }));
    req.end();
  });
}

export async function checkProxyHealth(accountId: string, sample: PoolProxy, refresh: boolean): Promise<ProbeResult> {
  const { value } = await cached(
    `rotating:health:${accountId}`,
    HEALTH_TTL,
    () => probeProxy(sample),
    refresh ? { maxAgeSeconds: 15 } : {},
  );
  return value;
}

async function collect(
  account: WebshareAccount,
  category?: RotatingPoolCategory,
  refresh = false,
): Promise<{ status: PoolAccountStatus; proxies: PoolProxy[] }> {
  const base = { id: account.id, label: account.label };

  function skip(reason: string, extra?: { usedGb?: number; limitGb?: number; expiresAt?: number }) {
    return { status: { ...base, ...extra, included: false as const, proxies: 0, reason }, proxies: [] };
  }

  let expiresAt: number;
  let throttled: boolean;
  try {
    const sub = await getSubscriptionStatus(account.api_key);
    expiresAt = sub.expiresAt;
    throttled = sub.throttled;
  } catch (error) {
    console.error("[rotating] akhir periode langganan tidak terbaca", account.label, error);
    return skip("could not read subscription expiry");
  }

  const remaining = expiresAt - Date.now();
  if (remaining <= 0) return skip("subscription period ended", { expiresAt });
  if (remaining >= EXPIRY_WINDOW_MS) return skip("7 or more days left in subscription", { expiresAt });
  if (throttled) return skip("bandwidth limit reached (throttled)", { expiresAt });

  let usedGb: number;
  let limitGb: number;
  try {
    const { usage } = await getBandwidth(account, { refresh });
    usedGb = usage.usedGb;
    limitGb = usage.limitGb;

    if (usage.throttled) {
      return skip("bandwidth limit reached (throttled)", { usedGb, limitGb, expiresAt });
    }

    if (usage.limitGb > 0) {
      const reserve = account.rotating_reserve_gb ?? 0;
      if (usage.usedGb >= usage.limitGb) {
        return skip("bandwidth limit reached", { usedGb, limitGb, expiresAt });
      }
      if (reserve > 0) {
        const budget = usage.limitGb - reserve;
        if (usage.usedGb >= budget) {
          return skip("bandwidth reserve reached", { usedGb, limitGb, expiresAt });
        }
      } else {
        const safetyBuffer = Math.min(0.5, usage.limitGb * 0.01);
        if (usage.usedGb >= usage.limitGb - safetyBuffer) {
          return skip("bandwidth limit reached", { usedGb, limitGb, expiresAt });
        }
      }
    }
  } catch (error) {
    console.error("[rotating] bandwidth tidak terbaca", account.label, error);
    return skip("could not read bandwidth", { expiresAt });
  }

  try {
    const backbone = (category === "residential" || category === "mix") && proxyKind(account.proxy_subtype) === "residential";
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
    if (proxies.length === 0) {
      return skip("no valid proxies", { usedGb, limitGb, expiresAt });
    }
    const health = await checkProxyHealth(account.id, proxies[0], refresh);
    if (!health.ok) {
      return skip(health.reason, { usedGb, limitGb, expiresAt });
    }
    return {
      status: { ...base, included: true, proxies: proxies.length, reason: null, expiresAt, usedGb, limitGb },
      proxies,
    };
  } catch (error) {
    console.error("[rotating] daftar proxy gagal", account.label, error);
    return skip("failed to load proxy list", { usedGb, limitGb, expiresAt });
  }
}

async function buildPool(category?: RotatingPoolCategory, refresh = false): Promise<RotatingPool> {
  const accounts = (await db().listAccounts()).filter(
    (account) =>
      account.rotating_enabled
      && account.status !== "disabled"
      && (!category || category === "mix" || kategoriAkun(account) === category),
  );

  const statuses: PoolAccountStatus[] = [];
  const proxies: PoolProxy[] = [];
  let cursor = 0;

  async function worker() {
    while (cursor < accounts.length) {
      const account = accounts[cursor++];
      const result = await collect(account, category, refresh);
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
  const { value: pool } = await cached(
    key,
    POOL_TTL,
    () => buildPool(category, Boolean(options.fresh)),
    options.fresh ? { maxAgeSeconds: 5 } : {},
  );
  const now = Date.now();
  const expired = new Set<string>();
  const accounts = pool.accounts.map((account): PoolAccountStatus => {
    if (!account.included || account.expiresAt > now) return account;
    expired.add(account.id);
    return {
      id: account.id,
      label: account.label,
      proxies: 0,
      usedGb: account.usedGb,
      limitGb: account.limitGb,
      expiresAt: account.expiresAt,
      included: false,
      reason: "subscription period ended",
    };
  });
  if (expired.size === 0) return pool;
  return { ...pool, accounts, proxies: pool.proxies.filter((proxy) => !expired.has(proxy.accountId)) };
}

export async function invalidateRotatingPool(): Promise<void> {
  await Promise.all([
    invalidate(POOL_KEY),
    invalidate(POOL_KEY + ":datacenter"),
    invalidate(POOL_KEY + ":residential"),
    invalidate(POOL_KEY + ":mix"),
  ]);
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
