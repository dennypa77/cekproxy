import { jsonError, jsonOk } from "@/lib/api-route";
import { getStaticDatacenterInventory } from "@/lib/services/static-pool";
import { isAdmin } from "@/lib/session";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  if (!(await isAdmin())) return jsonError("Tidak diizinkan.", 401);
  const fresh = new URL(request.url).searchParams.get("fresh") === "1";
  try {
    const inventory = await getStaticDatacenterInventory({ fresh });
    return jsonOk(inventory);
  } catch (error) {
    console.error("[admin/static-pool/inventory] gagal memuat stok pool", error);
    return jsonError("Failed to inspect datacenter pool inventory.", 500);
  }
}
