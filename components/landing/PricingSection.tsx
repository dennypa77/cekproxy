import Image from "next/image";
import type { ReactNode } from "react";
import { CheckIcon, LocateIcon, ServerIcon, ShopIcon, SwapIcon, WhatsAppIcon } from "@/components/icons";
import { OrderButton, RotatingOrderButton } from "@/components/landing/OrderButton";
import { PricingTabs, type PricingTab } from "@/components/landing/PricingTabs";
import { Badge, buttonClass, cn } from "@/components/ui";
import { checkoutEnabled } from "@/lib/env";
import { isiVar } from "@/lib/i18n";
import { bahasaSekarang, kamus } from "@/lib/kamus";
import { waOrderGeneralLink } from "@/lib/links";
import { negaraTersedia } from "@/lib/locations";
import {
  labelBandwidth,
  MASA_AKTIF_HARI,
  rupiah,
  usd,
  usdPerHari,
  usdPerIp,
} from "@/lib/pricing";
import { getCatalog } from "@/lib/services/pricing";

const CELL = "px-1 py-3 min-[360px]:px-1.5 sm:px-5 sm:py-3.5";
const RATE = "hidden whitespace-nowrap sm:table-cell";

function CountryFlags({ codes, names }: { codes: readonly string[]; names: Intl.DisplayNames }) {
  return (
    <ul className="flex flex-wrap gap-1.5">
      {codes.map((code) => {
        const name = names.of(code) ?? code;
        return (
          <li
            key={code}
            title={name}
            className="inline-flex items-center gap-1.5 rounded-md border border-line bg-paper/40 px-1.5 py-1"
          >
            <Image
              src={"/flags/" + code.toLowerCase() + ".png"}
              width={24}
              height={18}
              alt={name}
              unoptimized
              className="h-3 w-4 rounded-[2px] object-cover sm:h-3.5 sm:w-[19px]"
            />
            <span aria-hidden="true" className="font-mono text-[10px] leading-none font-semibold text-muted">
              {code}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function PricingRow({
  plan,
  highlight,
  bandwidth,
  price,
  unitRate,
  action,
}: {
  plan: string;
  highlight?: string;
  bandwidth?: string;
  price: number;
  unitRate: string;
  action: ReactNode;
}) {
  return (
    <tr className="transition-colors hover:bg-brand-softer">
      <th scope="row" className={CELL}>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="font-display text-sm font-extrabold whitespace-nowrap text-ink sm:text-base">{plan}</span>
          {highlight && (
            <span className="rounded-full bg-brand-soft px-1.5 py-0.5 text-[10px] leading-tight font-bold whitespace-nowrap text-ink">
              {highlight}
            </span>
          )}
        </div>
      </th>
      {bandwidth && <td className={cn(CELL, "whitespace-nowrap text-muted")}>{bandwidth}</td>}
      <td className={cn(CELL, "whitespace-nowrap tabular-nums")}>
        <span className="font-display text-sm font-extrabold text-ink sm:text-base">{usd(price)}</span>
        <span className="block text-[11px] text-muted sm:text-xs">{rupiah(price)}</span>
      </td>
      <td className={cn(CELL, RATE, "text-muted tabular-nums")}>{unitRate}</td>
      <td className={cn(CELL, "text-right max-sm:[&_a]:px-2.5 max-sm:[&_a]:text-xs max-sm:[&_svg]:hidden")}>
        {action}
      </td>
    </tr>
  );
}

export async function PricingSection() {
  const [k, bahasa, catalog] = await Promise.all([kamus(), bahasaSekarang(), getCatalog()]);
  const { harga } = k;
  const countryNames = new Intl.DisplayNames([bahasa], { type: "region" });
  const duration = new Intl.NumberFormat(bahasa, { style: "unit", unit: "day", unitDisplay: "long" });
  const rotatingPools = Array.from(Map.groupBy(catalog.paketRotating, (paket) => paket.kategoriId));

  function columns(rotating: boolean) {
    return (
      <>
        <th scope="col" className={CELL}>{rotating ? harga.kolom.durasi : harga.kolom.jumlahIp}</th>
        {!rotating && <th scope="col" className={CELL}>{harga.kolom.bandwidth}</th>}
        <th scope="col" className={CELL}>{harga.kolom.harga}</th>
        <th scope="col" className={cn(CELL, RATE)}>{rotating ? harga.kolom.perHari : harga.kolom.perIp}</th>
        <th scope="col" className={cn(CELL, "text-right")}>{harga.kolom.aksi}</th>
      </>
    );
  }

  function details(description: string, locations: ReactNode, badge?: string) {
    return (
      <div className="space-y-4 p-3.5 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="max-w-3xl text-sm text-muted">{description}</p>
          {badge && <Badge>{badge}</Badge>}
        </div>
        <div className="space-y-2">
          <h3 className="flex items-center gap-1.5 text-xs font-bold tracking-wide text-ink uppercase">
            <LocateIcon className="size-4 text-brand" /> {harga.lokasiTersedia}
          </h3>
          {locations}
        </div>
      </div>
    );
  }

  const tabs: PricingTab[] = catalog.kategoriHarga.map((kategori) => ({
    id: kategori.id,
    label: kategori.nama,
    icon: kategori.id === "datacenter" ? <ServerIcon className="size-4" /> : <ShopIcon className="size-4" />,
    details: details(
      harga.kategori[kategori.id as keyof typeof harga.kategori]?.ringkasan ?? kategori.ringkasan,
      <CountryFlags codes={negaraTersedia(kategori.id)} names={countryNames} />,
      isiVar(harga.labelMasaAktif, { hari: MASA_AKTIF_HARI }),
    ),
    columns: columns(false),
    rows: (
      <tbody className="divide-y divide-line">
        {kategori.grup.flatMap((grup) => grup.paket).map((paket) => (
          <PricingRow
            key={paket.sku}
            plan={paket.ip + " IP"}
            highlight={paket.populer ? harga.palingLaris : undefined}
            bandwidth={labelBandwidth(paket.bandwidthGb)}
            price={paket.hargaRp}
            unitRate={"≈" + usdPerIp(paket)}
            action={<OrderButton paket={paket} kategori={kategori.nama} />}
          />
        ))}
      </tbody>
    ),
  }));

  tabs.push({
    id: "rotating",
    label: harga.rotatingJudulAwal,
    icon: <SwapIcon className="size-4" />,
    details: details(
      harga.rotatingIsi,
      <div className="grid gap-3 md:grid-cols-2">
        {rotatingPools.map(([poolId, plans]) => (
          <div key={poolId} className="min-w-0 rounded-xl border border-line p-2.5 sm:p-3">
            <p className="mb-2 text-xs font-semibold text-ink">{plans[0].kategoriNama}</p>
            <CountryFlags codes={negaraTersedia(poolId)} names={countryNames} />
          </div>
        ))}
      </div>,
    ),
    columns: columns(true),
    rows: rotatingPools.map(([poolId, plans]) => (
      <tbody key={poolId} className="divide-y divide-line">
        <tr>
          <th
            scope="rowgroup"
            colSpan={4}
            className="border-b border-line bg-surface-2 px-2 py-2 text-xs font-semibold tracking-wide text-ink sm:px-5"
          >
            {plans[0].kategoriNama} {harga.poolSuffix}
          </th>
        </tr>
        {plans.map((paket) => (
          <PricingRow
            key={paket.sku}
            plan={duration.format(paket.hari)}
            highlight={paket.populer ? harga.palingHemat : undefined}
            price={paket.hargaRp}
            unitRate={"≈$" + usdPerHari(paket)}
            action={<RotatingOrderButton paket={paket} />}
          />
        ))}
      </tbody>
    )),
  });

  return (
    <section id="pricing" aria-labelledby="pricing-heading" className="scroll-mt-20 py-14 sm:py-20">
      <div className="mx-auto max-w-6xl px-4">
        <div className="mx-auto max-w-2xl text-center">
          <h2 id="pricing-heading" className="font-display text-3xl leading-tight font-extrabold tracking-tight text-ink uppercase sm:text-4xl">
            {harga.judul} <span className="text-brand">{harga.judulAksen}</span>
          </h2>
          <p className="mt-3 text-sm text-muted sm:text-base">
            {checkoutEnabled() ? harga.ringkasCheckout : harga.ringkasWa}
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <Badge tone="green">{harga.tanpaBiaya}</Badge>
            <Badge tone="blue">{harga.aktifHariSama}</Badge>
          </div>
        </div>

        <PricingTabs tabs={tabs} />

        <div className="mt-6 grid gap-4 lg:grid-cols-[1fr_auto] lg:items-center">
          <div className="rounded-2xl border border-line bg-surface p-4 sm:p-5">
            <p className="mb-3 text-xs font-bold tracking-wider text-muted uppercase">{harga.termasukJudul}</p>
            <ul className="grid gap-2 sm:grid-cols-2">
              {harga.termasuk.map((item) => (
                <li key={item} className="flex items-start gap-2 text-sm text-ink">
                  <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-ok-soft text-ok">
                    <CheckIcon className="size-3.5" strokeWidth={3} />
                  </span>
                  {item}
                </li>
              ))}
            </ul>
          </div>
          <a
            href={waOrderGeneralLink()}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonClass("secondary", "sm", "justify-self-start")}
          >
            <WhatsAppIcon className="size-4" /> {harga.tanyaPaket}
          </a>
        </div>
      </div>
    </section>
  );
}
