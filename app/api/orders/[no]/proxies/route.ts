import { jsonError, jsonOk, loadCustomerOrderRoute } from "@/lib/api-route";
import { customerErrorMessage } from "@/lib/customer-errors";
import { db } from "@/lib/db";
import { getRotatingGatewayConfig } from "@/lib/env";
import type { ProxiesResponse } from "@/lib/public-types";
import { getProxies } from "@/lib/services/proxy-data";
import { reconcilePendingReplaces } from "@/lib/services/replace";
import { staticSlotUsername } from "@/lib/services/static-pool";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(request: Request, { params }: { params: Promise<{ no: string }> }) {
  const loaded = await loadCustomerOrderRoute(request, (await params).no);
  if (!loaded.ok) return loaded.response;
  const { order, account, expired } = loaded.ctx;

  if (order.order_type === "static_pool") {
    const gateway = getRotatingGatewayConfig();
    if (!gateway) return jsonError("Gateway proxy sedang tidak tersedia.", 503);
    const [slots, latest] = await Promise.all([db().listStaticPoolSlots(order.id), db().getOrder(order.id)]);
    const current = latest ?? order;
    return jsonOk<ProxiesResponse>({
      proxies: slots.map((slot) => ({
        ip: gateway.host,
        port: gateway.port,
        username: staticSlotUsername(slot),
        password: expired ? "••••••••" : (current.api_key ?? ""),
        country: slot.country_code,
        valid: true,
      })),
      replaceUsed: current.replace_used,
      replaceQuota: current.replace_quota,
      pendingReplace: false,
      masked: expired,
    });
  }

  if (!account) return jsonError("Pesanan belum terhubung ke akun.", 404);

  let pending = 0;
  try {
    pending = await reconcilePendingReplaces(order, account);
  } catch (error) {
    console.error("[api:proxies] rekonsiliasi replace gagal", error);
  }

  try {
    const fresh = new URL(request.url).searchParams.get("fresh") === "1";
    const proxies = await getProxies(account, { fresh });
    const latest = (await db().getOrder(order.id)) ?? order;

    return jsonOk<ProxiesResponse>({
      proxies: proxies.map((p) => ({
        ip: p.proxy_address,
        port: p.port,
        username: p.username,
        // Pesanan expired: daftar tetap tampil (diburamkan) tanpa password asli.
        password: expired ? "••••••••" : p.password,
        country: p.country_code,
        valid: p.valid,
      })),
      replaceUsed: latest.replace_used,
      replaceQuota: latest.replace_quota,
      pendingReplace: pending > 0,
      masked: expired,
    });
  } catch (error) {
    return jsonError(customerErrorMessage(error, "proxies"), 502);
  }
}
