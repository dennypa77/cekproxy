import { PricingManager, type PricingGroupSection } from "@/components/admin/PricingManager";
import { DEFAULT_PRICE_BY_SKU, labelBandwidth, labelDurasi, MASA_AKTIF_HARI } from "@/lib/pricing";
import { getCatalog } from "@/lib/services/pricing";
import { requireAdmin } from "@/lib/session";

export const metadata = { title: "Pricing" };
export const dynamic = "force-dynamic";

export default async function AdminPricingPage() {
  await requireAdmin();
  const catalog = await getCatalog({ fresh: true });

  const sections: PricingGroupSection[] = [
    ...catalog.kategoriHarga.flatMap((kategori) =>
      kategori.grup.map((grup) => ({
        id: `${kategori.id}-${grup.label}`,
        title: `${kategori.nama} — ${grup.label}`,
        subtitle: `Static ${kategori.nama} proxies · ${MASA_AKTIF_HARI} days active period`,
        items: grup.paket.map((paket) => ({
          sku: paket.sku,
          label: `${kategori.nama} ${paket.ip} IP · ${labelBandwidth(paket.bandwidthGb)}`,
          sublabel: `${paket.ip} IP · ${labelBandwidth(paket.bandwidthGb)} · ${MASA_AKTIF_HARI} days`,
          defaultPrice: DEFAULT_PRICE_BY_SKU.get(paket.sku) ?? paket.hargaRp,
          currentPrice: paket.hargaRp,
          unitCount: paket.ip,
          unitName: "IP" as const,
        })),
      })),
    ),
    {
      id: "rotating",
      title: "Rotating Proxy API",
      subtitle: "Shared rotating pool sold by duration",
      items: catalog.paketRotating.map((paket) => ({
        sku: paket.sku,
        label: `${paket.kategoriNama} Rotating · ${labelDurasi(paket.hari)}`,
        sublabel: `${paket.kategoriNama} pool · ${paket.hari} days`,
        defaultPrice: DEFAULT_PRICE_BY_SKU.get(paket.sku) ?? paket.hargaRp,
        currentPrice: paket.hargaRp,
        unitCount: paket.hari,
        unitName: "day" as const,
      })),
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-ink">Product Pricing</h1>
        <p className="mt-1 text-sm text-muted">
          Adjust the Rupiah price of every proxy plan. Changes apply immediately to the storefront, checkout invoices,
          and order renewal messages.
        </p>
      </div>

      <PricingManager sections={sections} />
    </div>
  );
}
