import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { ROTATING_KEY_PATTERN } from "@/lib/api-key";
import { db } from "@/lib/db";
import { getRotatingGatewayConfig, isTestMode } from "@/lib/env";
import { getRotatingPool, pickRandom, type PoolProxy } from "@/lib/services/rotating";
import { authorizeRotating } from "@/lib/services/rotating-access";
import { resolveHealthyStaticSlot } from "@/lib/services/static-pool";
import { z } from "@/lib/zod";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const orderKey = z.string().regex(ROTATING_KEY_PATTERN);
const sessionIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const meter = { orderId: z.uuid(), sessionId: z.uuid() };
const inputSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("connect"),
    apiKey: orderKey,
    country: z.string().regex(/^[A-Z]{2}$/).optional(),
    session: sessionIdSchema.optional(),
    slot: z.number().int().min(1).max(10_000).optional(),
  }),
  z.object({ action: z.literal("grant"), ...meter, apiKey: orderKey, bytes: z.number().int().min(1).max(2_000_000) }),
  z.object({ action: z.literal("close"), ...meter, bytes: z.number().int().min(0).max(100_000_000_000_000) }),
]);

/**
 * Rendezvous (HRW) hashing: selama proxy terpilih masih ada di pool, session
 * yang sama selalu mendapat IP yang sama walau proxy lain bertambah/berkurang.
 */
function pickSticky(proxies: PoolProxy[], seed: string): PoolProxy | undefined {
  let best: PoolProxy | undefined;
  let bestScore = "";
  for (const proxy of proxies) {
    const score = createHash("sha256").update(`${seed}:${proxy.ip}:${proxy.port}:${proxy.accountId}`).digest("hex");
    if (!best || score > bestScore) {
      best = proxy;
      bestScore = score;
    }
  }
  return best;
}

function backboneStickySlot(seed: string): number {
  const digest = createHash("sha256").update(seed).digest();
  return 1 + (digest.readUInt32BE(0) % 10_000);
}

function reply(value: object, status = 200) {
  return NextResponse.json(value, { status, headers: { "cache-control": "no-store" } });
}

export async function POST(request: Request) {
  const config = getRotatingGatewayConfig();
  if (!config) return reply({ error: "Gateway unavailable" }, 404);

  const provided = Buffer.from(request.headers.get("x-rotating-gateway-secret") ?? "");
  const expected = Buffer.from(config.secret);
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
    return reply({ error: "Gateway authentication failed" }, 401);
  }

  const input = inputSchema.safeParse(await request.json().catch(() => null));
  if (!input.success) return reply({ error: "Invalid gateway request" }, 400);
  const data = input.data;
  if (data.action !== "connect") {
    const bytes = await db().meterRotatingTraffic({
      orderId: data.orderId,
      sessionId: data.sessionId,
      bytes: data.bytes,
      apiKey: data.action === "grant" ? data.apiKey : null,
      close: data.action === "close",
    });
    return reply({ bytes });
  }

  const auth = await authorizeRotating(
    new Request(request.url, {
      headers: { "x-api-key": data.apiKey },
    }),
    { allowStaticPool: true },
  );
  if (!auth.ok) return reply({ error: auth.denied.error }, auth.denied.status);
  const order = auth.order;
  if (!order.rotating_bandwidth_gb || !order.rotating_pool) {
    return reply({ error: "This order has no metered access" }, 403);
  }
  if ((order.rotating_bytes_used ?? 0) >= order.rotating_bandwidth_gb * 1_000_000_000) {
    return reply({ error: "Bandwidth limit reached" }, 403);
  }

  const demo = isTestMode();
  const demoPort = Number(process.env.ROTATING_GATEWAY_TEST_UPSTREAM_PORT);
  if (demo && (!Number.isSafeInteger(demoPort) || demoPort < 1 || demoPort > 65535)) {
    return reply({ error: "Demo traffic requires a loopback test proxy" }, 503);
  }

  if (order.order_type === "static_pool") {
    if (!data.slot) {
      return reply({ error: "Use a static proxy slot username (dmproxy-slot-N)" }, 403);
    }
    const resolved = await resolveHealthyStaticSlot(order, data.slot);
    if (!resolved.ok) return reply({ error: resolved.error }, resolved.status);
    if (resolved.expiresAt <= Date.now()) return reply({ error: "Validity has ended" }, 403);
    return reply({
      orderId: order.id,
      expiresAt: resolved.expiresAt,
      upstream: {
        host: demo ? "127.0.0.1" : resolved.slot.proxy_ip,
        port: demo ? demoPort : resolved.slot.proxy_port,
        username: resolved.slot.proxy_user,
        password: resolved.slot.proxy_pass,
      },
    });
  }

  const pool = await getRotatingPool({ category: order.rotating_pool });
  const choices = data.country
    ? pool.proxies.filter((proxy) => (proxy.country ?? "").toUpperCase() === data.country)
    : pool.proxies;
  const stickySeed = data.session ? `${order.id}:${data.country ?? "ANY"}:${data.session}` : null;
  const proxy = stickySeed ? pickSticky(choices, stickySeed) : pickRandom(choices, 1)[0];
  if (!proxy) return reply({ error: "No proxy available from this pool right now" }, 503);
  const account = pool.accounts.find((item) => item.id === proxy.accountId);
  if (!account?.included) return reply({ error: "Source account unavailable" }, 503);
  const expiresAt = Math.min(Date.parse(order.expires_at), account.expiresAt);
  if (expiresAt <= Date.now()) return reply({ error: "Validity has ended" }, 403);

  const username = proxy.ip === "p.webshare.io"
    ? [
        proxy.username,
        data.country?.toLowerCase(),
        stickySeed ? String(backboneStickySlot(stickySeed)) : "rotate",
      ].filter(Boolean).join("-")
    : proxy.username;
  return reply({ orderId: order.id, expiresAt, upstream: {
    host: demo ? "127.0.0.1" : proxy.ip,
    port: demo ? demoPort : proxy.port,
    username,
    password: proxy.password,
  } });
}
