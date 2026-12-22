"use client";

import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { CopyIcon, WhatsAppIcon } from "@/components/icons";
import { Badge, Button, buttonClass, Card, inputClass, labelClass } from "@/components/ui";
import { copyText } from "@/lib/client/clipboard";
import { pesanPerpanjangan, waTo } from "@/lib/links";
import { rupiah } from "@/lib/pricing";

export interface RenewalPlanOption {
  sku: string;
  name: string;
  specLabel: string;
  durationDays: number;
  priceRp: number;
  rotating: boolean;
}

const MATCH_BADGE = {
  invoice: { tone: "green", label: "from invoice" },
  exact: { tone: "green", label: "exact match" },
  approx: { tone: "yellow", label: "closest plan" },
  custom: { tone: "blue", label: "custom plan" },
  unknown: { tone: "gray", label: "not synced" },
} as const;

export function RenewalMessage({
  host,
  orderNo,
  namaCustomer,
  expiresLabel,
  waNumber,
  detected,
  options,
}: {
  host: string;
  orderNo: string;
  namaCustomer: string | null;
  expiresLabel: string;
  waNumber: string | null;
  detected: {
    sku: string | null;
    name: string;
    specLabel: string;
    durationDays: number;
    priceRp: number | null;
    matchType: "invoice" | "exact" | "approx" | "custom" | "unknown";
    rotating: boolean;
  };
  options: RenewalPlanOption[];
}) {
  const [selectedSku, setSelectedSku] = useState<string>(detected.sku ?? "");
  const [planName, setPlanName] = useState<string>(detected.name);
  const [specLabel, setSpecLabel] = useState<string>(detected.specLabel);
  const [durationDays, setDurationDays] = useState<number>(detected.durationDays);
  const [priceRp, setPriceRp] = useState<number>(detected.priceRp ?? 0);
  const [customText, setCustomText] = useState<string | null>(null);

  const generated = pesanPerpanjangan({
    host,
    orderNo,
    namaCustomer,
    planName,
    specLabel,
    durationDays: durationDays > 0 ? durationDays : 30,
    priceRp: priceRp > 0 ? priceRp : null,
    expiresLabel,
    rotating: detected.rotating,
  });

  const teks = customText ?? generated;
  const disunting = customText !== null && customText !== generated;
  const badge = MATCH_BADGE[detected.matchType];

  function handleSelectPlan(sku: string) {
    setSelectedSku(sku);
    setCustomText(null);
    if (!sku) {
      setPlanName(detected.name);
      setSpecLabel(detected.specLabel);
      setDurationDays(detected.durationDays);
      setPriceRp(detected.priceRp ?? 0);
      return;
    }
    const found = options.find((opt) => opt.sku === sku);
    if (!found) return;
    setPlanName(found.name);
    setSpecLabel(found.specLabel);
    setDurationDays(found.durationDays);
    setPriceRp(found.priceRp);
  }

  async function salin() {
    const ok = await copyText(teks);
    if (ok) toast.success("Renewal message copied!");
    else toast.error("Failed to copy. Select the text and copy it manually.");
  }

  return (
    <Card>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-semibold text-ink">Plan &amp; renewal message</h2>
          <p className="text-xs text-muted">
            Detected plan details and ready-to-send renewal quote (safe for Shopee &amp; WhatsApp).
          </p>
        </div>
        <Link href="/admin/pricing" className="text-xs font-semibold text-brand-deep hover:underline">
          Edit prices →
        </Link>
      </div>

      <div className="mb-3 rounded-2xl border-2 border-line bg-paper p-3 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-bold text-ink">{detected.name}</span>
          <Badge tone={badge.tone}>{badge.label}</Badge>
        </div>
        <p className="mt-0.5 text-xs text-muted">{detected.specLabel}</p>
        <p className="mt-1 text-sm font-semibold text-brand-deep">
          {detected.priceRp ? `${rupiah(detected.priceRp)} / ${detected.durationDays} days` : "Price not set — select a plan or enter manually below"}
        </p>
      </div>

      <div className="mb-3 grid gap-2 sm:grid-cols-[1fr_110px_140px]">
        <div>
          <label className={labelClass} htmlFor="renew-plan">
            Plan for quote
          </label>
          <select
            id="renew-plan"
            value={selectedSku}
            onChange={(event) => handleSelectPlan(event.target.value)}
            className={inputClass}
          >
            <option value="">Detected / custom ({detected.name})</option>
            {options.map((opt) => (
              <option key={opt.sku} value={opt.sku}>
                {opt.name} — {rupiah(opt.priceRp)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelClass} htmlFor="renew-days">
            Days
          </label>
          <input
            id="renew-days"
            type="number"
            min={1}
            max={3650}
            value={durationDays || ""}
            onChange={(event) => {
              setDurationDays(Number(event.target.value) || 0);
              setCustomText(null);
            }}
            className={`${inputClass} font-mono`}
          />
        </div>
        <div>
          <label className={labelClass} htmlFor="renew-price">
            Price (IDR)
          </label>
          <input
            id="renew-price"
            type="number"
            min={0}
            step={1000}
            value={priceRp || ""}
            onChange={(event) => {
              setPriceRp(Number(event.target.value) || 0);
              setCustomText(null);
            }}
            placeholder="e.g. 132000"
            className={`${inputClass} font-mono`}
          />
        </div>
      </div>

      <textarea
        value={teks}
        onChange={(event) => setCustomText(event.target.value)}
        rows={14}
        spellCheck={false}
        aria-label="Renewal offer message"
        className="w-full rounded-2xl border-2 border-line bg-paper p-3 font-mono text-xs leading-relaxed text-ink focus:border-brand focus:outline-none"
      />

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button onClick={salin} size="sm">
          <CopyIcon className="size-4" /> Copy renewal message
        </Button>
        {waNumber && (
          <a
            href={waTo(waNumber, teks)}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonClass("secondary", "sm")}
          >
            <WhatsAppIcon className="size-4" /> Send via WhatsApp
          </a>
        )}
        {disunting && (
          <Button variant="secondary" size="sm" onClick={() => setCustomText(null)}>
            Reset
          </Button>
        )}
      </div>
    </Card>
  );
}
