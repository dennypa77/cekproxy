"use client";

import { useKamus } from "@/components/KamusProvider";
import { isiVar } from "@/lib/i18n";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { LogoTab, ServicePill } from "@/components/Brand";
import { Decor } from "@/components/Decor";
import {
  ChevronLeftIcon,
  ClockIcon,
  CopyIcon,
  KeyIcon,
  RefreshIcon,
  ServerIcon,
  UserIcon,
  WhatsAppIcon,
} from "@/components/icons";
import { Badge, Button, buttonClass, Card, CardHeader, cn, Pill } from "@/components/ui";
import { apiFetch } from "@/lib/client/api";
import { copyText } from "@/lib/client/clipboard";
import { countryFlag, countryName, formatTime } from "@/lib/format";
import { waExtendLink, waHelpLink } from "@/lib/links";
import type { RotatingInfo } from "@/lib/public-types";
import { ExpiryBanner } from "./ExpiryBanner";
import { OtherPlansCard } from "./OtherPlansCard";

export const WARNING_DAYS = 3;

export interface RotatingDashboardProps {
  orderNo: string;
  namaCustomer: string | null;
  expiresAtLabel: string;
  expiresDateShort: string;
  graceEndsLabel: string;
  daysLeft: number;
  expired: boolean;
  apiKey: string;
  baseUrl: string;
  ratePerMinute: number;
  poolSize: number;
  countries: { code: string; count: number }[];
  bandwidthLimitGb?: number;
  bandwidthUsedBytes?: number;
  proxyScheme?: "http" | "https";
  /** Tujuan tombol kembali: "/account" kalau pesanan ini ada di akun customer. */
  backHref?: string;
  backLabel?: string;
}

export function RotatingDashboard(props: RotatingDashboardProps) {
  const { k } = useKamus();
  const {
    orderNo,
    namaCustomer,
    expiresAtLabel,
    expiresDateShort,
    graceEndsLabel,
    daysLeft,
    expired,
    apiKey,
    baseUrl,
    ratePerMinute,
  } = props;

  const [pool, setPool] = useState({ poolSize: props.poolSize, countries: props.countries });
  const [bandwidthUsed, setBandwidthUsed] = useState(props.bandwidthUsedBytes ?? 0);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const expiringSoon = !expired && daysLeft <= WARNING_DAYS;

  const endpoint = `${baseUrl}/api/rotating?key=${apiKey}`;
  const bandwidthLimit = props.bandwidthLimitGb ?? 0;
  const metered = bandwidthLimit > 0;
  const curlExample = metered ? `curl "${endpoint}&format=json"` : `curl "${endpoint}&count=5"`;
  const proxyExample = `curl -x "${props.proxyScheme ?? "http"}://USER:PASS@HOST:PORT" https://api.ipify.org`;

  async function copy(text: string, label: string) {
    const ok = await copyText(text);
    if (ok) toast.success(`${label} copied`);
    else toast.error(k.dasbor.rotating.gagalSalin);
  }

  async function refreshPool() {
    setRefreshing(true);
    const result = await apiFetch<RotatingInfo>(`/api/rotating/info?key=${encodeURIComponent(apiKey)}&fresh=1`);
    setRefreshing(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    setPool({ poolSize: result.data.poolSize, countries: result.data.countries });
    setBandwidthUsed(result.data.bandwidthUsedBytes ?? 0);
    setUpdatedAt(result.data.updatedAt);
    toast.success(k.dasbor.rotating.poolDiperbarui);
  }

  return (
    <main id="top" className="relative mx-auto w-full max-w-5xl px-4 pb-14">
      <Decor />

      <div className="flex items-start justify-between gap-3">
        <Link
          href={props.backHref ?? "/"}
          className="mt-5 inline-flex items-center gap-1 rounded-full border-2 border-ink bg-surface px-3 py-1.5 text-sm font-semibold transition hover:bg-brand-softer"
        >
          <ChevronLeftIcon className="size-4" /> {props.backLabel ?? k.dasbor.cekPesananLain}
        </Link>
        <LogoTab size="sm" />
      </div>

      <header className="mt-4 mb-6">
        <p className="text-xs font-bold tracking-widest text-muted uppercase">{k.dasbor.nomorPesanan}</p>
        <h1 className="font-mono text-2xl font-bold break-all text-brand-deep sm:text-3xl">{orderNo}</h1>
        <div className="mt-3 flex flex-wrap gap-2">
          <Pill
            icon={<span className={cn("size-2.5 rounded-full", expired ? "bg-bad" : expiringSoon ? "bg-warn" : "bg-ok")} />}
          >
            {expired ? k.dasbor.status.habis : expiringSoon ? k.dasbor.status.akanHabis : k.dasbor.status.aktif}
          </Pill>
          <span className="inline-flex items-center gap-1.5 rounded-full border-2 border-ink bg-brand-soft px-3 py-1 text-xs font-bold">
            <RefreshIcon className="size-3.5" /> Rotating
          </span>
          {metered && (
            <span className="inline-flex items-center rounded-full border-2 border-line px-3 py-1 text-xs font-semibold">
              {isiVar(k.dasbor.rotating.bandwidthTerpakai, {
                used: (bandwidthUsed / 1_000_000_000).toFixed(2), limit: bandwidthLimit,
              })}
            </span>
          )}
          {namaCustomer && (
            <span className="inline-flex items-center gap-1.5 rounded-full border-2 border-ink bg-surface px-3 py-1 text-xs font-bold">
              <UserIcon className="size-3.5" /> {namaCustomer}
            </span>
          )}
        </div>
      </header>

      <div className="space-y-6">
        <ExpiryBanner
          orderNo={orderNo}
          expired={expired}
          daysLeft={daysLeft}
          expiresDateShort={expiresDateShort}
          graceEndsLabel={graceEndsLabel}
          warningDays={WARNING_DAYS}
        />

        <div className="grid gap-6 md:grid-cols-5">
          <Card className="flex flex-col md:col-span-2">
            <CardHeader title={k.dasbor.masaBerlaku} accent={k.dasbor.periode} icon={<ClockIcon className="size-5" />} />
            <div
              className={cn(
                "rounded-2xl border-2 border-ink p-4 text-center",
                expired ? "bg-bad-soft" : expiringSoon ? "bg-warn-soft" : "bg-brand-softer",
              )}
            >
              {expired ? (
                <p className="font-display text-3xl font-extrabold uppercase">Expired</p>
              ) : (
                <p className="font-display">
                  <span className="text-6xl leading-none font-extrabold text-ink">{daysLeft}</span>
                  <span className="ml-2 text-lg font-bold uppercase">days left</span>
                </p>
              )}
            </div>
            <p className="mt-4 text-sm text-muted">{k.dasbor.berlakuSampai}</p>
            <p className="font-bold text-ink">{expiresAtLabel}</p>

            <div className="mt-auto pt-5">
              <p className="mb-2 text-xs font-bold tracking-wider text-muted uppercase">Renew</p>
              <a
                href={waExtendLink(orderNo, expiresDateShort)}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonClass("primary", "sm", "w-full")}
              >
                <WhatsAppIcon className="size-4" /> Renew now
              </a>
              <p className="mt-1.5 text-center text-xs text-muted">{k.dasbor.tanpaBiaya}</p>
            </div>
          </Card>

          <Card className="md:col-span-3">
            <CardHeader
              title={k.dasbor.proxy.judul}
              accent={k.dasbor.rotating.pool}
              description={isiVar(k.dasbor.rotating.poolRingkas, { jumlah: pool.poolSize, rate: ratePerMinute })}
              icon={<ServerIcon className="size-5" />}
              action={
                <Button variant="secondary" size="sm" onClick={refreshPool} loading={refreshing}>
                  {!refreshing && <RefreshIcon className="size-4" />}
                  <span className="hidden sm:inline">Reload</span>
                </Button>
              }
            />
            <div className="rounded-2xl border-2 border-ink bg-brand-softer p-4 text-center">
              <p className="font-display text-5xl font-extrabold text-ink">{pool.poolSize}</p>
              <p className="text-sm text-muted">proxies ready to use</p>
            </div>

            <p className="mt-4 mb-2 text-xs font-bold tracking-wider text-muted uppercase">{k.dasbor.rotating.negaraTersedia}</p>
            {pool.countries.length === 0 ? (
              <p className="rounded-2xl border-2 border-dashed border-ink/40 bg-paper p-3 text-center text-sm text-muted">
                {k.dasbor.rotating.belumAdaNegara}
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {pool.countries.map((country) => (
                  <Badge key={country.code} tone="blue">
                    {countryFlag(country.code)} {countryName(country.code)}: {country.count}
                  </Badge>
                ))}
              </div>
            )}
            {updatedAt && <p className="mt-3 text-xs text-muted">Updated {formatTime(updatedAt)}</p>}
          </Card>
        </div>

        <Card>
          <CardHeader
            title={k.dasbor.rotating.judulEndpoint}
            accent={k.dasbor.rotating.aksenEndpoint}
            description={k.dasbor.rotating.panggil}
            icon={<KeyIcon className="size-5" />}
          />

          {expired && (
            <p className="mb-4 rounded-2xl border-2 border-ink bg-bad-soft px-4 py-3 text-sm font-semibold">
              {k.dasbor.rotating.kunciMati}
            </p>
          )}

          <div className={cn("space-y-4", expired && "pointer-events-none opacity-50 blur-[2px] select-none")}>
            <div>
              <p className="mb-1.5 text-xs font-bold tracking-wider text-muted uppercase">API key (secret)</p>
              <div className="flex flex-col gap-2 sm:flex-row">
                <code className="flex-1 rounded-2xl border-2 border-ink bg-paper px-3.5 py-2.5 font-mono text-sm break-all">
                  {apiKey}
                </code>
                <Button variant="secondary" onClick={() => copy(apiKey, k.dasbor.rotating.kunci)}>
                  <CopyIcon className="size-4" /> Copy
                </Button>
              </div>
            </div>

            <div>
              <p className="mb-1.5 text-xs font-bold tracking-wider text-muted uppercase">{k.dasbor.rotating.alamat}</p>
              <div className="flex flex-col gap-2 sm:flex-row">
                <code className="flex-1 rounded-2xl border-2 border-ink bg-paper px-3.5 py-2.5 font-mono text-sm break-all">
                  {endpoint}
                </code>
                <Button variant="primary" onClick={() => copy(endpoint, k.dasbor.rotating.alamat)}>
                  <CopyIcon className="size-4" /> Copy
                </Button>
              </div>
            </div>

            <div>
              <p className="mb-1.5 text-xs font-bold tracking-wider text-muted uppercase">{k.dasbor.rotating.contohPakai}</p>
              <div className="space-y-2">
                <div className="flex flex-col gap-2 sm:flex-row">
                  <code className="flex-1 rounded-2xl border-2 border-line bg-surface-2 px-3.5 py-2.5 font-mono text-xs break-all text-ink">
                    {curlExample}
                  </code>
                  <Button variant="secondary" onClick={() => copy(curlExample, k.dasbor.rotating.contohPerintah)}>
                    <CopyIcon className="size-4" /> Copy
                  </Button>
                </div>
                <p className="text-xs text-muted">
                  {k.dasbor.rotating.balasan}
                </p>
                <code className="block rounded-2xl border-2 border-line bg-paper px-3.5 py-2.5 font-mono text-xs break-all text-muted">
                  {proxyExample}
                </code>
              </div>
            </div>

            <div>
              <p className="mb-2 text-xs font-bold tracking-wider text-muted uppercase">{k.dasbor.rotating.opsiParameter}</p>
              <div className="overflow-x-auto rounded-2xl border-2 border-ink">
                <table className="w-full min-w-[520px] text-left text-sm">
                  <thead className="bg-ink text-xs font-bold tracking-wider text-paper uppercase">
                    <tr>
                      <th className="px-3 py-2.5">{k.dasbor.rotating.parameter}</th>
                      <th className="px-3 py-2.5">{k.dasbor.rotating.nilai}</th>
                      <th className="px-3 py-2.5">{k.dasbor.rotating.keterangan}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    <tr>
                      <td className="px-3 py-2 font-mono">count</td>
                      <td className="px-3 py-2 font-mono">1–50</td>
                      <td className="px-3 py-2">{k.dasbor.rotating.descCount}</td>
                    </tr>
                    <tr>
                      <td className="px-3 py-2 font-mono">country</td>
                      <td className="px-3 py-2 font-mono">US, SG, ID…</td>
                      <td className="px-3 py-2">{k.dasbor.rotating.descCountry}</td>
                    </tr>
                    {metered && (
                      <tr>
                        <td className="px-3 py-2 font-mono">session</td>
                        <td className="px-3 py-2 font-mono">abc1, bot1…</td>
                        <td className="px-3 py-2">
                          Sticky session (keeps the same IP while the session name stays the same; or use username{" "}
                          <code className="font-mono">dmproxy-session-abc1</code> /{" "}
                          <code className="font-mono">dmproxy-SG-session-abc1</code> directly).
                        </td>
                      </tr>
                    )}
                    <tr>
                      <td className="px-3 py-2 font-mono">format</td>
                      <td className="px-3 py-2 font-mono">
                        ip:port:user:pass, user:pass@ip:port, {metered ? "" : "ip:port, "}json
                      </td>
                      <td className="px-3 py-2">{k.dasbor.rotating.descFormat}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            <p className="rounded-2xl border-2 border-ink bg-warn-soft px-4 py-3 text-sm">
              <b>{k.dasbor.rotating.rahasia}</b> Anyone who has it can use your quota. If it leaks, contact the admin to
              request a new key.
            </p>
          </div>
        </Card>

        <OtherPlansCard />

        <div className="flex flex-col items-center gap-3 pt-4">
          <a href={waHelpLink(orderNo)} target="_blank" rel="noopener noreferrer" className={buttonClass("secondary", "sm")}>
            <WhatsAppIcon className="size-4" /> Need help? Chat with the admin
          </a>
          <ServicePill />
        </div>
      </div>
    </main>
  );
}
