import "server-only";
import { db, type Order, type WebshareAccount } from "../db";
import { planDetail, planLabel } from "../plan-type";
import { buildCatalog, labelBandwidth, MASA_AKTIF_HARI, type PricingCatalog } from "../pricing";
import { kategoriAkun } from "../stok-match";

const TTL_MS = 10_000;
let cachedOverrides: { value: Record<string, number>; loadedAt: number } | null = null;

/** Ambil katalog produk dengan harga terbaru (termasuk override dari admin). */
export async function getCatalog(options: { fresh?: boolean } = {}): Promise<PricingCatalog> {
  const now = Date.now();
  if (!options.fresh && cachedOverrides && now - cachedOverrides.loadedAt < TTL_MS) {
    return buildCatalog(cachedOverrides.value);
  }
  try {
    const overrides = await db().listPriceOverrides();
    cachedOverrides = { value: overrides, loadedAt: now };
    return buildCatalog(overrides);
  } catch (error) {
    console.error("[pricing] gagal memuat override harga, memakai bawaan", error);
    return buildCatalog({});
  }
}

export function invalidatePricingCache(): void {
  cachedOverrides = null;
}

export interface OrderPlanInfo {
  sku: string | null;
  name: string;
  specLabel: string;
  durationDays: number;
  priceRp: number | null;
  matchType: "invoice" | "exact" | "approx" | "custom" | "unknown";
  ip: number | null;
  bandwidthGb: number | null;
  rotating: boolean;
}

/**
 * Deteksi paket/plan yang digunakan sebuah order beserta harga terbarunya.
 * Prioritas:
 * 1. SKU dari invoice yang disetujui (paling pasti)
 * 2. Spesifikasi akun Webshare (kategori + jumlah IP + bandwidth GB)
 * 3. Info pool/kuota untuk order rotating
 */
export function resolveOrderPlan(
  order: Order,
  account: WebshareAccount | null | undefined,
  catalog: PricingCatalog,
  invoiceSku?: string | null,
  slotCount?: number,
): OrderPlanInfo {
  if (invoiceSku) {
    const item = catalog.findItem(invoiceSku);
    if (item) {
      return {
        sku: item.sku,
        name: item.nama,
        specLabel:
          item.produk === "statis"
            ? `${item.ip} IP · Bandwidth ${labelBandwidth(item.bandwidthGb)}`
            : `Rotating Pool · ${item.masaAktifHari} hari`,
        durationDays: item.masaAktifHari,
        priceRp: item.hargaRp,
        matchType: "invoice",
        ip: item.produk === "statis" ? item.ip : null,
        bandwidthGb: item.produk === "statis" ? item.bandwidthGb : null,
        rotating: item.produk === "rotating",
      };
    }
  }

  if (order.order_type === "static_pool") {
    const ip = typeof slotCount === "number" && slotCount > 0 ? slotCount : null;
    const gb = order.rotating_bandwidth_gb ?? null;
    const bwLabel = gb ? labelBandwidth(gb) : "?";
    if (ip && gb) {
      const exact = catalog.semuaPaket.find(
        (p) => p.kategoriId === "datacenter" && p.ip === ip && p.bandwidthGb === gb,
      );
      if (exact) {
        return {
          sku: exact.sku,
          name: `Datacenter ${exact.ip} IP · ${labelBandwidth(exact.bandwidthGb)}`,
          specLabel: `${exact.ip} IP · Bandwidth ${labelBandwidth(exact.bandwidthGb)} (Static Pool)`,
          durationDays: MASA_AKTIF_HARI,
          priceRp: exact.hargaRp,
          matchType: "exact",
          ip: exact.ip,
          bandwidthGb: exact.bandwidthGb,
          rotating: false,
        };
      }
      const dcPlans = catalog.semuaPaket.filter((p) => p.kategoriId === "datacenter");
      if (dcPlans.length > 0) {
        const score = (p: (typeof dcPlans)[number]) =>
          Math.abs(p.ip - ip) / ip + Math.abs(p.bandwidthGb - gb) / gb;
        const closest = dcPlans.reduce((best, p) => (score(p) < score(best) ? p : best));
        return {
          sku: closest.sku,
          name: `Datacenter ${ip} IP · ${bwLabel}`,
          specLabel: `${ip} IP · Bandwidth ${bwLabel} (Static Pool · terdekat: ${closest.ip} IP · ${labelBandwidth(closest.bandwidthGb)})`,
          durationDays: MASA_AKTIF_HARI,
          priceRp: closest.hargaRp,
          matchType: "approx",
          ip,
          bandwidthGb: gb,
          rotating: false,
        };
      }
    }
    return {
      sku: null,
      name: `Datacenter Static Pool${ip ? ` ${ip} IP` : ""} · ${bwLabel}`,
      specLabel: `${ip ? `${ip} IP · ` : ""}Bandwidth ${bwLabel}`,
      durationDays: MASA_AKTIF_HARI,
      priceRp: null,
      matchType: "custom",
      ip,
      bandwidthGb: gb,
      rotating: false,
    };
  }

  if (order.order_type === "rotating") {
    if (order.rotating_bandwidth_gb && order.rotating_pool) {
      const poolLabel =
        order.rotating_pool === "datacenter"
          ? "Datacenter"
          : order.rotating_pool === "mix"
            ? "Mix (Datacenter + Residential)"
            : "Residential";
      return {
        sku: null,
        name: `Rotating ${poolLabel} · ${labelBandwidth(order.rotating_bandwidth_gb)}`,
        specLabel: `Pool ${poolLabel} · Kuota ${labelBandwidth(order.rotating_bandwidth_gb)}`,
        durationDays: MASA_AKTIF_HARI,
        priceRp: null,
        matchType: "custom",
        ip: null,
        bandwidthGb: order.rotating_bandwidth_gb,
        rotating: true,
      };
    }
    return {
      sku: null,
      name: "Rotating API Pool",
      specLabel: `Pool bersama · ${order.rate_per_minute} req/menit`,
      durationDays: MASA_AKTIF_HARI,
      priceRp: null,
      matchType: "unknown",
      ip: null,
      bandwidthGb: null,
      rotating: true,
    };
  }

  if (!account) {
    return {
      sku: null,
      name: "Belum terhubung ke akun",
      specLabel: "Tidak ada akun tertaut",
      durationDays: MASA_AKTIF_HARI,
      priceRp: null,
      matchType: "unknown",
      ip: null,
      bandwidthGb: null,
      rotating: false,
    };
  }

  const kategori = kategoriAkun(account);
  const ip = account.proxy_count;
  const gb = account.bandwidth_limit_gb;

  if (kategori && typeof ip === "number" && ip > 0) {
    const bwLabel = typeof gb === "number" ? (gb > 0 ? labelBandwidth(gb) : "Unlimited") : "?";
    const exact =
      typeof gb === "number" && gb > 0
        ? catalog.semuaPaket.find((p) => p.kategoriId === kategori && p.ip === ip && p.bandwidthGb === gb)
        : undefined;

    if (exact) {
      return {
        sku: exact.sku,
        name: `${exact.kategoriNama} ${exact.ip} IP · ${labelBandwidth(exact.bandwidthGb)}`,
        specLabel: `${exact.ip} IP · Bandwidth ${labelBandwidth(exact.bandwidthGb)}`,
        durationDays: MASA_AKTIF_HARI,
        priceRp: exact.hargaRp,
        matchType: "exact",
        ip: exact.ip,
        bandwidthGb: exact.bandwidthGb,
        rotating: false,
      };
    }

    const candidates = catalog.semuaPaket.filter((p) => p.kategoriId === kategori);
    if (candidates.length > 0) {
      const score = (p: (typeof candidates)[number]) =>
        Math.abs(p.ip - ip) / ip + (gb && gb > 0 ? Math.abs(p.bandwidthGb - gb) / gb : 0);
      const closest = candidates.reduce((best, p) => (score(p) < score(best) ? p : best));
      return {
        sku: closest.sku,
        name: `${closest.kategoriNama} ${ip} IP · ${bwLabel}`,
        specLabel: `${ip} IP · Bandwidth ${bwLabel} (terdekat: ${closest.ip} IP · ${labelBandwidth(closest.bandwidthGb)})`,
        durationDays: MASA_AKTIF_HARI,
        priceRp: closest.hargaRp,
        matchType: "approx",
        ip,
        bandwidthGb: gb,
        rotating: false,
      };
    }
  }

  return {
    sku: null,
    name: planLabel(account),
    specLabel: planDetail(account) ?? "Info plan belum disinkron (klik Recheck API key di halaman akun)",
    durationDays: MASA_AKTIF_HARI,
    priceRp: null,
    matchType: "unknown",
    ip: ip ?? null,
    bandwidthGb: gb ?? null,
    rotating: false,
  };
}
