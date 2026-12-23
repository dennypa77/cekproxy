import { z } from "@/lib/zod";
import { jsonError, jsonOk, loadCustomerOrderRoute } from "@/lib/api-route";
import { isIPv4 } from "@/lib/ip";
import type { ReplaceResponse } from "@/lib/public-types";
import { performReplace } from "@/lib/services/replace";
import { replaceStaticPoolSlot } from "@/lib/services/static-pool";

export const dynamic = "force-dynamic";
// Replace async bisa memakan waktu ±30 detik (polling dibatasi 25 detik).
export const maxDuration = 60;

const bodySchema = z.object({
  ip: z.string().trim().min(1, { error: "IP proxy tidak valid." }),
  username: z.string().trim().optional(),
  country: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^(ANY|[A-Z]{2})$/, { error: "Pilihan negara tidak valid." }),
});

export async function POST(request: Request, { params }: { params: Promise<{ no: string }> }) {
  const loaded = await loadCustomerOrderRoute(request, (await params).no, { bucket: "replace", requireNotExpired: true });
  if (!loaded.ok) return loaded.response;

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError(parsed.error.issues[0]?.message ?? "Data tidak valid.", 400);

  try {
    if (loaded.ctx.order.order_type === "static_pool") {
      const slotMatch = /^dmproxy(?:-[A-Z]{2})?-slot-([1-9][0-9]{0,4})$/i.exec(parsed.data.username ?? "");
      if (!slotMatch) return jsonError("Slot proxy tidak valid.", 400);
      const slotIndex = Number.parseInt(slotMatch[1], 10);
      const result = await replaceStaticPoolSlot(loaded.ctx.order, slotIndex, parsed.data.country);
      if (!result.ok) return jsonError(result.error, result.status);
      return jsonOk<ReplaceResponse>({
        status: "success",
        message: `Proxy slot #${slotIndex} berhasil diganti (${result.slot.country_code}).`,
        replaceUsed: result.order.replace_used,
        replaceQuota: result.order.replace_quota,
      });
    }

    if (!isIPv4(parsed.data.ip)) return jsonError("IP proxy tidak valid.", 400);
    if (!loaded.ctx.account) return jsonError("Akun tidak ditemukan.", 404);

    const result = await performReplace(
      { ...loaded.ctx, account: loaded.ctx.account },
      parsed.data.ip,
      parsed.data.country,
    );
    if (result.status === "failed") return jsonError(result.message, result.httpStatus);
    return jsonOk<ReplaceResponse>({
      status: result.status,
      message: result.message,
      replaceUsed: result.order.replace_used,
      replaceQuota: result.order.replace_quota,
    });
  } catch (error) {
    console.error("[api:replace]", error);
    return jsonError("Replace IP gagal diproses. Silakan coba lagi beberapa saat lagi.", 500);
  }
}
