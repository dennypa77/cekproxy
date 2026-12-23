import { jsonOk, loadCustomerOrderRoute } from "@/lib/api-route";
import type { BandwidthResponse } from "@/lib/public-types";
import { BANDWIDTH_UNAVAILABLE, getBandwidth, toBandwidthResponse } from "@/lib/services/proxy-data";
import { BYTES_PER_GB } from "@/lib/webshare";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ no: string }> }) {
  const loaded = await loadCustomerOrderRoute(request, (await params).no);
  if (!loaded.ok) return loaded.response;

  const { order, account } = loaded.ctx;
  if (order.order_type === "static_pool") {
    const limitGb = order.rotating_bandwidth_gb ?? 0;
    const usedGb = (order.rotating_bytes_used ?? 0) / BYTES_PER_GB;
    const unlimited = limitGb <= 0;
    return jsonOk<BandwidthResponse>({
      available: true,
      usedGb: Math.round(usedGb * 100) / 100,
      limitGb,
      unlimited,
      percent: unlimited ? null : Math.round((usedGb / limitGb) * 1000) / 10,
      periodStart: order.created_at,
      periodEnd: order.expires_at,
      updatedAt: new Date().toISOString(),
    });
  }

  if (!account) {
    return jsonOk<BandwidthResponse>({ available: false, message: BANDWIDTH_UNAVAILABLE });
  }

  const refresh = new URL(request.url).searchParams.get("refresh") === "1";
  try {
    const { usage, cachedAt } = await getBandwidth(account, { refresh });
    return jsonOk<BandwidthResponse>(toBandwidthResponse(usage, cachedAt));
  } catch (error) {
    console.error("[api:bandwidth]", error);
    return jsonOk<BandwidthResponse>({ available: false, message: BANDWIDTH_UNAVAILABLE });
  }
}
