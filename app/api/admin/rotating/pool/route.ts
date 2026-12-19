import { jsonError, jsonOk } from "@/lib/api-route";
import type { AdminRotatingPoolResponse } from "@/lib/public-types";
import { getRotatingPool } from "@/lib/services/rotating";
import { isAdmin } from "@/lib/session";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  if (!(await isAdmin())) return jsonError("Tidak diizinkan.", 401);

  const fresh = new URL(request.url).searchParams.get("fresh") === "1";
  try {
    const pool = await getRotatingPool({ fresh });
    return jsonOk<AdminRotatingPoolResponse>({
      totalProxies: pool.proxies.length,
      builtAt: new Date(pool.builtAt).toISOString(),
      accounts: pool.accounts,
    });
  } catch (error) {
    console.error("[admin/rotating/pool] gagal memuat status pool", error);
    return jsonError("Failed to inspect rotating pool.", 500);
  }
}
