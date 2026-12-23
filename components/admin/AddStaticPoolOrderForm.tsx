"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createStaticPoolOrderAction } from "@/app/admin/actions";
import { RefreshIcon } from "@/components/icons";
import { ResultDetails } from "@/components/ResultDetails";
import { Badge, Button, inputClass, labelClass } from "@/components/ui";
import { useServerForm } from "@/components/useServerForm";
import { apiFetch } from "@/lib/client/api";
import { countryFlag, countryName, formatTime } from "@/lib/format";
import { labelBandwidth, rupiah } from "@/lib/pricing";

interface InventoryData {
  totalProxies: number;
  accountsChecked: number;
  accountsIncluded: number;
  countries: { code: string; count: number }[];
  builtAt: string;
}

export interface StaticDcPriceRef {
  ip: number;
  bandwidthGb: number;
  hargaRp: number;
}

interface RegionRow {
  id: number;
  country: string;
  count: number;
}

const BANDWIDTH_PRESETS = [250, 1000] as const;

export function AddStaticPoolOrderForm({
  gatewayConfigured,
  dcPrices,
}: {
  gatewayConfigured: boolean;
  dcPrices: StaticDcPriceRef[];
}) {
  const [inventory, setInventory] = useState<InventoryData | null>(null);
  const [invLoading, setInvLoading] = useState(false);
  const [invError, setInvError] = useState<string | null>(null);

  const [bandwidthGb, setBandwidthGb] = useState<number>(250);
  const [rows, setRows] = useState<RegionRow[]>([{ id: 1, country: "ANY", count: 50 }]);
  const [nextId, setNextId] = useState(2);
  const [createdPath, setCreatedPath] = useState<string | null>(null);

  const loadInventory = useCallback(async (fresh = false) => {
    setInvLoading(true);
    setInvError(null);
    const res = await apiFetch<InventoryData>(`/api/admin/static-pool/inventory${fresh ? "?fresh=1" : ""}`);
    setInvLoading(false);
    if (!res.ok) {
      setInvError(res.error);
      return;
    }
    setInventory(res.data);
  }, []);

  useEffect(() => {
    void loadInventory(false);
  }, [loadInventory]);

  const { pending, state, onSubmit, formRef } = useServerForm(createStaticPoolOrderAction, {
    resetOnSuccess: true,
    onSuccess: (result) => {
      setRows([{ id: 1, country: "ANY", count: 50 }]);
      setNextId(2);
      setBandwidthGb(250);
      const prefix = "Customer page: ";
      const line = result.details?.find((detail) => detail.startsWith(prefix));
      setCreatedPath(line?.slice(prefix.length) ?? null);
    },
  });

  const availByCountry = useMemo(
    () => new Map((inventory?.countries ?? []).map((c) => [c.code, c.count])),
    [inventory],
  );

  const totalIps = rows.reduce((sum, r) => sum + (r.count > 0 ? r.count : 0), 0);

  const shortageError = useMemo(() => {
    if (!inventory) return null;
    if (totalIps > inventory.totalProxies) {
      return `Total diminta (${totalIps} IP) melebihi stok sehat di pool (${inventory.totalProxies} IP).`;
    }
    const perCountry = new Map<string, number>();
    for (const r of rows) {
      if (r.country === "ANY" || r.count <= 0) continue;
      perCountry.set(r.country, (perCountry.get(r.country) ?? 0) + r.count);
    }
    for (const [code, req] of perCountry.entries()) {
      const avail = availByCountry.get(code) ?? 0;
      if (req > avail) {
        return `Region ${code} diminta ${req} IP, tersedia ${avail} IP sehat.`;
      }
    }
    return null;
  }, [inventory, rows, totalIps, availByCountry]);

  const matchedPrice = useMemo(
    () => dcPrices.find((p) => p.ip === totalIps && p.bandwidthGb === bandwidthGb) ?? null,
    [dcPrices, totalIps, bandwidthGb],
  );

  const regionsJson = JSON.stringify(
    rows.filter((r) => r.count > 0).map((r) => ({ country: r.country, count: r.count })),
  );

  function addRow() {
    const used = new Set(rows.map((r) => r.country));
    const nextCountry = inventory?.countries.find((c) => !used.has(c.code))?.code ?? "ANY";
    setRows((prev) => [...prev, { id: nextId, country: nextCountry, count: 10 }]);
    setNextId((n) => n + 1);
  }

  function updateRow(id: number, patch: Partial<Pick<RegionRow, "country" | "count">>) {
    setRows((prev) => prev.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  }

  function removeRow(id: number) {
    setRows((prev) => (prev.length > 1 ? prev.filter((row) => row.id !== id) : prev));
  }

  return (
    <form ref={formRef} onSubmit={onSubmit} className="space-y-4">
      {!gatewayConfigured && (
        <p className="rounded-xl bg-warn-soft p-3 text-xs font-semibold text-ink">
          Configure the rotating gateway env before creating a static pool order.
        </p>
      )}

      {/* Live healthy datacenter pool stock */}
      <div className="rounded-2xl border-2 border-line bg-paper p-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="font-bold text-ink">Datacenter pool stock: </span>
            {inventory ? (
              <>
                <Badge tone={inventory.totalProxies > 0 ? "green" : "red"}>
                  {inventory.totalProxies} healthy IPs
                </Badge>
                <span className="ml-2 text-muted">
                  from {inventory.accountsIncluded} / {inventory.accountsChecked} DC accounts · updated{" "}
                  {formatTime(inventory.builtAt)}
                </span>
              </>
            ) : invError ? (
              <span className="text-bad">{invError}</span>
            ) : (
              <span className="text-muted">checking healthy datacenter accounts…</span>
            )}
          </div>
          <Button variant="secondary" size="xs" onClick={() => void loadInventory(true)} loading={invLoading}>
            {!invLoading && <RefreshIcon className="size-3.5" />} Refresh stock
          </Button>
        </div>
        {inventory && inventory.countries.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {inventory.countries.slice(0, 12).map((c) => (
              <Badge key={c.code} tone="blue">
                {countryFlag(c.code)} {c.code}: {c.count}
              </Badge>
            ))}
          </div>
        )}
      </div>

      {/* Bandwidth selector (250 GB / 1000 GB + custom) */}
      <div>
        <label className={labelClass} htmlFor="sp_bw">
          Bandwidth limit (GB)
        </label>
        <div className="flex flex-wrap items-center gap-2">
          {BANDWIDTH_PRESETS.map((gb) => (
            <Button
              key={gb}
              variant={bandwidthGb === gb ? "primary" : "secondary"}
              size="sm"
              onClick={() => setBandwidthGb(gb)}
            >
              {labelBandwidth(gb)}
            </Button>
          ))}
          <input
            id="sp_bw"
            name="bandwidth_gb"
            type="number"
            min={1}
            max={100000}
            required
            value={bandwidthGb || ""}
            onChange={(e) => setBandwidthGb(Number(e.target.value) || 0)}
            className={`${inputClass} w-32 font-mono`}
          />
          <span className="text-xs text-muted">GB</span>
        </div>
      </div>

      {/* Regions & IP counts */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className={labelClass}>Regions &amp; IP count</label>
          <div className="flex flex-wrap items-center gap-1.5">
            {[50, 100, 200, 500].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setRows((prev) => [{ ...prev[0], count: preset }])}
                className="rounded-full border border-line bg-surface px-2.5 py-0.5 text-xs font-semibold text-muted hover:border-ink hover:text-ink"
              >
                {preset} IP
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          {rows.map((row) => (
            <div key={row.id} className="grid grid-cols-[1fr_110px_auto] items-center gap-2">
              <select
                value={row.country}
                onChange={(e) => updateRow(row.id, { country: e.target.value })}
                className={inputClass}
                aria-label="Region"
              >
                <option value="ANY">
                  🎲 Random / Any region{inventory ? ` (${inventory.totalProxies} avail)` : ""}
                </option>
                {(inventory?.countries ?? []).map((c) => (
                  <option key={c.code} value={c.code}>
                    {countryFlag(c.code)} {countryName(c.code)} ({c.code}) — {c.count} avail
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={1}
                max={2000}
                required
                value={row.count || ""}
                onChange={(e) => updateRow(row.id, { count: Number(e.target.value) || 0 })}
                className={`${inputClass} font-mono`}
                placeholder="IPs"
                aria-label="IP count"
              />
              <Button
                variant="secondary"
                size="sm"
                onClick={() => removeRow(row.id)}
                disabled={rows.length <= 1}
                title="Remove region"
              >
                ✕
              </Button>
            </div>
          ))}
        </div>

        <input type="hidden" name="regions_json" value={regionsJson} />

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <Button variant="secondary" size="xs" onClick={addRow}>
            + Add region
          </Button>
          <div className="text-right text-sm">
            <span className="font-bold text-ink">Total IP: {totalIps} IP</span>
            <span className="mx-1.5 text-muted">·</span>
            <span className="text-muted">{labelBandwidth(bandwidthGb)}</span>
            {matchedPrice && (
              <span className="ml-2 font-semibold text-brand-deep">({rupiah(matchedPrice.hargaRp)})</span>
            )}
          </div>
        </div>

        {shortageError && (
          <p className="rounded-xl bg-bad-soft px-3 py-2 text-xs font-semibold text-bad">{shortageError}</p>
        )}
      </div>

      {/* Order metadata */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className={labelClass} htmlFor="sp_order_no">
            Order number
          </label>
          <input
            id="sp_order_no"
            name="shopee_order_no"
            required
            autoComplete="off"
            className={`${inputClass} font-mono uppercase`}
          />
        </div>
        <div>
          <label className={labelClass} htmlFor="sp_nama">
            Customer name (optional)
          </label>
          <input id="sp_nama" name="nama_customer" maxLength={100} className={inputClass} />
        </div>
      </div>

      <div>
        <label className={labelClass} htmlFor="sp_wa">
          Buyer&apos;s WhatsApp number (optional)
        </label>
        <input id="sp_wa" name="wa_number" type="tel" inputMode="numeric" placeholder="0812-3456-7890" className={inputClass} />
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label className={labelClass} htmlFor="sp_days">
            Duration (days)
          </label>
          <input
            id="sp_days"
            name="duration_days"
            type="number"
            min={1}
            max={3650}
            defaultValue={30}
            required
            className={inputClass}
          />
        </div>
        <div>
          <label className={labelClass} htmlFor="sp_replace">
            Replace quota
          </label>
          <input
            id="sp_replace"
            name="replace_quota"
            type="number"
            min={0}
            max={10000}
            defaultValue={10}
            required
            className={inputClass}
          />
        </div>
        <div>
          <label className={labelClass} htmlFor="sp_rate">
            Limit / min
          </label>
          <input
            id="sp_rate"
            name="rate_per_minute"
            type="number"
            min={1}
            max={100000}
            defaultValue={600}
            required
            className={inputClass}
          />
        </div>
      </div>

      <div>
        <label className={labelClass} htmlFor="sp_catatan">
          Notes (optional)
        </label>
        <input id="sp_catatan" name="catatan" maxLength={2000} className={inputClass} />
      </div>

      <Button type="submit" loading={pending} disabled={!gatewayConfigured || totalIps < 1 || Boolean(shortageError)}>
        Create static datacenter order ({totalIps} IP · {labelBandwidth(bandwidthGb)})
      </Button>
      <ResultDetails state={state} />
      {state?.ok && createdPath && (
        <Link href={createdPath} target="_blank" className="inline-block text-sm text-brand-deep hover:underline">
          Open customer page →
        </Link>
      )}
    </form>
  );
}
