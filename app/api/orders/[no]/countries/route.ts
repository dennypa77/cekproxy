import { EXPIRED_MESSAGE, jsonError, jsonOk, loadCustomerOrderRoute } from "@/lib/api-route";
import { customerErrorMessage } from "@/lib/customer-errors";
import type { CountryOption } from "@/lib/public-types";
import { getCountries } from "@/lib/services/proxy-data";
import { getStaticDatacenterInventory } from "@/lib/services/static-pool";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ no: string }> }) {
  const loaded = await loadCustomerOrderRoute(request, (await params).no);
  if (!loaded.ok) return loaded.response;
  if (loaded.ctx.expired) return jsonError(EXPIRED_MESSAGE, 403);

  try {
    if (loaded.ctx.order.order_type === "static_pool") {
      const inv = await getStaticDatacenterInventory();
      return jsonOk<CountryOption[]>(inv.countries);
    }
    if (!loaded.ctx.account) return jsonError("Akun tidak ditemukan.", 404);
    const countries = await getCountries(loaded.ctx.account);
    const options: CountryOption[] = Object.entries(countries)
      .map(([code, count]) => ({ code: code.toUpperCase(), count }))
      .sort((a, b) => b.count - a.count);
    return jsonOk(options);
  } catch (error) {
    return jsonError(customerErrorMessage(error, "countries"), 502);
  }
}
