"use client";

import { useKamus } from "@/components/KamusProvider";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  AlertIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CopyIcon,
  DownloadIcon,
  KeyIcon,
  LockIcon,
  RefreshIcon,
  ServerIcon,
  SwapIcon,
  WhatsAppIcon,
} from "@/components/icons";
import { Badge, Button, Card, CardHeader, cn, inputClass } from "@/components/ui";
import { apiFetch, orderApi } from "@/lib/client/api";
import { copyText, downloadText } from "@/lib/client/clipboard";
import { countryFlag, countryName } from "@/lib/format";
import { waQuotaLink } from "@/lib/links";
import {
  formatProxy,
  PROXY_FORMATS,
  type ProxiesResponse,
  type ProxyCredentials,
  type ProxyFormat,
  type PublicProxy,
  type ReplaceResponse,
} from "@/lib/public-types";
import { CredentialsModal } from "./CredentialsModal";
import { ReplaceModal } from "./ReplaceModal";

const PAGE_SIZE = 100;
const FORMAT_STORAGE_KEY = "dm-proxy-format";
const ALL_COUNTRIES = "ALL";

export function ProxySection({
  orderNo,
  expired,
  replaceUsed,
  replaceQuota,
  onQuotaChange,
  isPooledStatic = false,
}: {
  orderNo: string;
  expired: boolean;
  replaceUsed: number;
  replaceQuota: number;
  onQuotaChange: (used: number, total: number) => void;
  isPooledStatic?: boolean;
}) {
  const { k } = useKamus();
  const [data, setData] = useState<ProxiesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [format, setFormat] = useState<ProxyFormat>("ip:port:user:pass");
  const [page, setPage] = useState(1);
  const [replaceTarget, setReplaceTarget] = useState<PublicProxy | null>(null);
  const [country, setCountry] = useState<string>(ALL_COUNTRIES);
  const [credentialsOpen, setCredentialsOpen] = useState(false);
  const pendingPolls = useRef(0);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(FORMAT_STORAGE_KEY);
      if (saved && (PROXY_FORMATS as readonly string[]).includes(saved)) {
        if (!(isPooledStatic && saved === "ip:port")) setFormat(saved as ProxyFormat);
      }
    } catch {
      // abaikan (mode privat)
    }
  }, [isPooledStatic]);

  const load = useCallback(
    async (fresh = false) => {
      setLoading(true);
      const result = await apiFetch<ProxiesResponse>(orderApi(orderNo, `proxies${fresh ? "?fresh=1" : ""}`));
      setLoading(false);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setError(null);
      setData(result.data);
      onQuotaChange(result.data.replaceUsed, result.data.replaceQuota);
    },
    [orderNo, onQuotaChange],
  );

  useEffect(() => {
    void load();
  }, [load]);

  // Jika masih ada replace yang diproses, muat ulang otomatis (maks. 6x, tiap 20 detik).
  useEffect(() => {
    if (!data?.pendingReplace || pendingPolls.current >= 6) return;
    const timer = setTimeout(() => {
      pendingPolls.current += 1;
      void load(true);
    }, 20_000);
    return () => clearTimeout(timer);
  }, [data, load]);

  const proxies = useMemo(() => data?.proxies ?? [], [data]);

  // Negara yang benar-benar ada di pesanan ini, diurutkan dari jumlah terbanyak.
  const countryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const proxy of proxies) {
      const code = proxy.country ?? "";
      counts.set(code, (counts.get(code) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [proxies]);

  const visible = useMemo(
    () => (country === ALL_COUNTRIES ? proxies : proxies.filter((p) => (p.country ?? "") === country)),
    [proxies, country],
  );

  const totalPages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageItems = visible.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const remaining = Math.max(replaceQuota - replaceUsed, 0);
  const quotaExhausted = remaining === 0;
  const disabled = expired || !data;
  const validCount = visible.filter((p) => p.valid).length;
  const countryLabel = country === ALL_COUNTRIES ? "all countries" : countryName(country);
  const credentials: ProxyCredentials | null = proxies[0]
    ? { username: proxies[0].username, password: proxies[0].password }
    : null;

  function changeFormat(next: ProxyFormat) {
    setFormat(next);
    try {
      window.localStorage.setItem(FORMAT_STORAGE_KEY, next);
    } catch {
      // abaikan (mode privat)
    }
  }

  async function copyOne(proxy: PublicProxy) {
    const ok = await copyText(formatProxy(proxy, format));
    if (ok) toast.success(k.dasbor.proxy.tersalin);
    else toast.error(k.dasbor.proxy.gagalSalin);
  }

  async function copyAll() {
    if (!visible.length) return;
    const ok = await copyText(visible.map((p) => formatProxy(p, format)).join("\n"));
    if (ok) toast.success(visible.length + " proxies (" + countryLabel + ") copied");
    else toast.error(k.dasbor.proxy.gagalSalinTxt);
  }

  function download() {
    if (!visible.length) return;
    const suffix = country === ALL_COUNTRIES ? "" : "-" + country.toLowerCase();
    downloadText("proxy-" + orderNo + suffix + ".txt", visible.map((p) => formatProxy(p, format)).join("\n") + "\n");
    toast.success(visible.length + " proxies (" + countryLabel + ") downloaded");
  }

  function changeCountry(next: string) {
    setCountry(next);
    setPage(1);
  }

  function onCredentialsChanged() {
    setCredentialsOpen(false);
    void load(true);
  }

  function onReplaced(result: ReplaceResponse) {
    onQuotaChange(result.replaceUsed, result.replaceQuota);
    setReplaceTarget(null);
    pendingPolls.current = 0;
    void load(true);
  }

  return (
    <Card>
      <CardHeader
        title={k.dasbor.proxy.judul}
        accent={k.dasbor.proxy.aksen}
        description={
          data
            ? country === ALL_COUNTRIES
              ? proxies.length + " proxies · " + validCount + " valid"
              : visible.length + " of " + proxies.length + " proxies · " + validCount + " valid"
            : k.dasbor.proxy.memuat
        }
        icon={<ServerIcon className="size-5" />}
        action={
          <Button variant="secondary" size="sm" onClick={() => load(true)} disabled={loading} aria-label={k.dasbor.proxy.muatUlangAria}>
            <RefreshIcon className={cn("size-4", loading && "animate-spin")} />
            <span className="hidden sm:inline">Reload</span>
          </Button>
        }
      />

      {/* Toolbar */}
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-end lg:justify-between">
        <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-end">
          <div>
            <label htmlFor="country-filter" className="mb-1.5 block text-xs font-bold tracking-wider text-muted uppercase">
              Country
            </label>
            <select
              id="country-filter"
              value={country}
              onChange={(event) => changeCountry(event.target.value)}
              disabled={!data || proxies.length === 0}
              className={inputClass + " w-full sm:w-52"}
            >
              <option value={ALL_COUNTRIES}>All countries ({proxies.length})</option>
              {countryCounts.map(([code, count]) => (
                <option key={code || "unknown"} value={code}>
                  {countryFlag(code)} {countryName(code)} ({count})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="format-select" className="mb-1.5 block text-xs font-bold tracking-wider text-muted uppercase">
              Format
            </label>

            <select
              id="format-select"
              value={format}
              onChange={(event) => changeFormat(event.target.value as ProxyFormat)}
              className={inputClass + " w-full font-mono sm:w-56"}
            >
              {(isPooledStatic ? PROXY_FORMATS.filter((f) => f !== "ip:port") : PROXY_FORMATS).map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-end">
          {!isPooledStatic && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setCredentialsOpen(true)}
              disabled={disabled || !credentials}
            >
              <KeyIcon className="size-4" /> User &amp; pass
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={copyAll} disabled={disabled || !visible.length}>
            <CopyIcon className="size-4" /> Copy {country === ALL_COUNTRIES ? "all" : "filtered"}
          </Button>
          <Button variant="primary" size="sm" onClick={download} disabled={disabled || !visible.length}>
            <DownloadIcon className="size-4" /> Download .txt
          </Button>
        </div>
      </div>

      {/* Kuota replace */}
      <div
        className={cn(
          "mb-4 flex flex-col gap-3 rounded-2xl border-2 border-ink px-4 py-3 sm:flex-row sm:items-center sm:justify-between",
          quotaExhausted && !expired ? "bg-warn-soft" : "bg-brand-softer",
        )}
      >
        <div className="flex items-center gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-ink text-paper" aria-hidden="true">
            <SwapIcon className="size-4" />
          </span>
          <div>
            <p className="text-sm font-bold text-ink">
              Replaces left: {remaining} of {replaceQuota}
            </p>
            <QuotaDots remaining={remaining} total={replaceQuota} />
          </div>
        </div>
        {quotaExhausted && !expired && (
          <div className="flex flex-wrap items-center gap-2 text-sm font-semibold">
            {k.dasbor.proxy.kuotaHabis}
            <a
              href={waQuotaLink(orderNo)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-full bg-ink px-3 py-1 text-xs font-bold text-paper"
            >
              <WhatsAppIcon className="size-3.5" /> WhatsApp
            </a>
          </div>
        )}
      </div>

      {data?.pendingReplace && (
        <div className="mb-4 flex items-center gap-2 rounded-2xl border-2 border-ink bg-brand-soft px-4 py-3 text-sm font-semibold">
          <RefreshIcon className="size-4 animate-spin" />
          {k.dasbor.proxy.sedangDiganti}
        </div>
      )}

      {error && !data && (
        <div className="rounded-2xl border-2 border-ink bg-bad-soft p-4 text-sm">
          <p className="flex items-center gap-2 font-bold">
            <AlertIcon className="size-4" /> {error}
          </p>
          <Button variant="secondary" size="sm" className="mt-3" onClick={() => load(true)}>
            Try again
          </Button>
        </div>
      )}

      {!data && loading && (
        <div className="space-y-3" aria-busy="true">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="h-16 animate-pulse rounded-2xl bg-paper" />
          ))}
        </div>
      )}

      {data && proxies.length === 0 && (
        <p className="rounded-2xl border-2 border-dashed border-ink/40 bg-paper p-6 text-center text-sm text-muted">
          {k.dasbor.proxy.kosong}
        </p>
      )}

      {data && proxies.length > 0 && visible.length === 0 && (
        <p className="rounded-2xl border-2 border-dashed border-ink/40 bg-paper p-6 text-center text-sm text-muted">
          No proxies for {countryName(country)} on this order.
        </p>
      )}

      {data && visible.length > 0 && (
        <div className="relative">
          <div className={cn(expired && "pointer-events-none blur-[3px] select-none")} aria-hidden={expired}>
            {/* Mobile: kartu */}
            <ul className="space-y-3 md:hidden">
              {pageItems.map((proxy, index) => (
                <li key={`${proxy.ip}:${proxy.port}:${proxy.username}`} className="rounded-2xl border-2 border-ink bg-surface p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-mono text-sm font-bold break-all text-ink">
                        {proxy.ip}:{proxy.port}
                      </p>
                      <p className="mt-0.5 text-xs text-muted">
                        #{(currentPage - 1) * PAGE_SIZE + index + 1} · {countryFlag(proxy.country)} {countryName(proxy.country)}
                      </p>
                    </div>
                    <ValidBadge valid={proxy.valid} />
                  </div>
                  <p className="mt-2 rounded-xl bg-paper px-2.5 py-1.5 font-mono text-xs break-all text-muted">
                    user: <span className="font-semibold text-ink">{proxy.username}</span> · pass:{" "}
                    <span className="font-semibold text-ink">{proxy.password}</span>
                  </p>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <Button variant="secondary" size="sm" onClick={() => copyOne(proxy)}>
                      <CopyIcon className="size-4" /> Copy
                    </Button>
                    <Button
                      variant="brand"
                      size="sm"
                      onClick={() => setReplaceTarget(proxy)}
                      disabled={quotaExhausted || data.pendingReplace}
                    >
                      <SwapIcon className="size-4" /> Replace
                    </Button>
                  </div>
                </li>
              ))}
            </ul>

            {/* Desktop: tabel */}
            <div className="hidden overflow-x-auto rounded-2xl border-2 border-ink md:block">
              <table className="w-full text-left text-sm">
                <thead className="bg-ink text-xs font-bold tracking-wider text-paper uppercase">
                  <tr>
                    <th className="px-3 py-2.5">#</th>
                    <th className="px-3 py-2.5">IP</th>
                    <th className="px-3 py-2.5">Port</th>
                    <th className="px-3 py-2.5">Username</th>
                    <th className="px-3 py-2.5">{k.dasbor.proxy.kataSandi}</th>
                    <th className="px-3 py-2.5">{k.dasbor.proxy.negara}</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5 text-right">{k.dasbor.proxy.aksi}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {pageItems.map((proxy, index) => (
                    <tr key={`${proxy.ip}:${proxy.port}:${proxy.username}`} className="transition-colors hover:bg-brand-softer">
                      <td className="px-3 py-2 text-muted tabular-nums">{(currentPage - 1) * PAGE_SIZE + index + 1}</td>
                      <td className="px-3 py-2 font-mono font-semibold text-ink">{proxy.ip}</td>
                      <td className="px-3 py-2 font-mono tabular-nums">{proxy.port}</td>
                      <td className="px-3 py-2 font-mono">{proxy.username}</td>
                      <td className="px-3 py-2 font-mono">{proxy.password}</td>
                      <td className="px-3 py-2 whitespace-nowrap" title={proxy.country ?? undefined}>
                        {countryFlag(proxy.country)} {countryName(proxy.country)}
                      </td>
                      <td className="px-3 py-2">
                        <ValidBadge valid={proxy.valid} />
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex justify-end gap-2">
                          <Button variant="secondary" size="xs" onClick={() => copyOne(proxy)} aria-label={k.dasbor.proxy.salin}>
                            <CopyIcon className="size-3.5" /> Copy
                          </Button>
                          <Button
                            variant="brand"
                            size="xs"
                            onClick={() => setReplaceTarget(proxy)}
                            disabled={quotaExhausted || data.pendingReplace}
                          >
                            <SwapIcon className="size-3.5" /> Replace
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <nav className="mt-5 flex items-center justify-between gap-2" aria-label={k.dasbor.proxy.halamanAria}>
                <Button variant="secondary" size="sm" onClick={() => setPage(currentPage - 1)} disabled={currentPage <= 1}>
                  <ChevronLeftIcon className="size-4" /> <span className="hidden sm:inline">{k.dasbor.proxy.sebelumnya}</span>
                </Button>
                <span className="rounded-full bg-ink px-4 py-1.5 text-sm font-bold text-paper">
                  {currentPage} / {totalPages}
                </span>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setPage(currentPage + 1)}
                  disabled={currentPage >= totalPages}
                >
                  <span className="hidden sm:inline">{k.dasbor.proxy.berikutnya}</span> <ChevronRightIcon className="size-4" />
                </Button>
              </nav>
            )}
          </div>

          {expired && (
            <div className="absolute inset-0 flex items-start justify-center pt-10">
              <div className="mx-4 max-w-xs rounded-3xl border-2 border-ink bg-surface p-5 text-center text-sm">
                <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-ink text-paper" aria-hidden="true">
                  <LockIcon className="size-5" />
                </span>
                <p className="mt-3 font-display text-lg font-extrabold uppercase">
                  Proxy <span className="text-bad">inactive</span>
                </p>
                <p className="mt-1 text-muted">{k.dasbor.proxy.perpanjangUntukPakai}</p>
                <a
                  href="#top"
                  className="pointer-events-auto mt-3 inline-flex rounded-full bg-ink px-4 py-1.5 text-xs font-bold text-paper uppercase"
                >
                  {k.dasbor.proxy.lihatPerpanjangan}
                </a>
              </div>
            </div>
          )}
        </div>
      )}

      <CredentialsModal
        orderNo={orderNo}
        open={credentialsOpen}
        current={credentials}
        onClose={() => setCredentialsOpen(false)}
        onChanged={onCredentialsChanged}
      />

      <ReplaceModal
        orderNo={orderNo}
        proxy={replaceTarget}
        remaining={remaining}
        quota={replaceQuota}
        onClose={() => setReplaceTarget(null)}
        onReplaced={onReplaced}
      />
    </Card>
  );
}

function ValidBadge({ valid }: { valid: boolean }) {
  return valid ? <Badge tone="green">✓ Valid</Badge> : <Badge tone="red">✕ Invalid</Badge>;
}

/** Titik kuota: terisi = sisa, kosong = terpakai. Teks di atasnya membawa angka yang sama. */
function QuotaDots({ remaining, total }: { remaining: number; total: number }) {
  if (total <= 0 || total > 20) return null;
  return (
    <div className="mt-1 flex flex-wrap gap-1" aria-hidden="true">
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={cn("size-3 rounded-full border-2 border-ink", i < remaining ? "bg-brand" : "bg-surface")} />
      ))}
    </div>
  );
}
