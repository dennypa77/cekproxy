"use client";

import { useState } from "react";
import { resetProductPricesAction, saveProductPricesAction } from "@/app/admin/actions";
import { ActionButton } from "@/components/admin/ActionButton";
import { ResultDetails } from "@/components/ResultDetails";
import { Badge, Button, Card, inputClass } from "@/components/ui";
import { useServerForm } from "@/components/useServerForm";
import { IDR_PER_USD, rupiah, usd } from "@/lib/pricing";

export interface PricingRowItem {
  sku: string;
  label: string;
  sublabel: string;
  defaultPrice: number;
  currentPrice: number;
  unitCount: number;
  unitName: "IP" | "day";
}

export interface PricingGroupSection {
  id: string;
  title: string;
  subtitle: string;
  items: PricingRowItem[];
}

export function PricingManager({ sections }: { sections: PricingGroupSection[] }) {
  const initialPrices = Object.fromEntries(
    sections.flatMap((section) => section.items.map((item) => [item.sku, item.currentPrice])),
  );
  const [prices, setPrices] = useState<Record<string, number>>(initialPrices);
  const { pending, state, onSubmit } = useServerForm(saveProductPricesAction);

  const customCount = sections
    .flatMap((s) => s.items)
    .filter((item) => (prices[item.sku] ?? item.defaultPrice) !== item.defaultPrice).length;

  function setPrice(sku: string, raw: string) {
    const num = Number(raw);
    setPrices((prev) => ({ ...prev, [sku]: Number.isFinite(num) ? num : 0 }));
  }

  return (
    <form onSubmit={onSubmit} className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-ink bg-surface p-4">
        <div className="text-sm">
          <p className="font-semibold text-ink">
            Active overrides: <Badge tone={customCount > 0 ? "blue" : "gray"}>{customCount} custom</Badge>
          </p>
          <p className="mt-0.5 text-xs text-muted">
            USD display is calculated automatically from Rupiah (1 USD = {rupiah(IDR_PER_USD)}). Saved prices take
            effect immediately across the landing page, checkout, and order renewal messages.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ActionButton
            action={resetProductPricesAction}
            variant="dangerSoft"
            size="sm"
            confirm="Reset all product prices back to their built-in defaults?"
          >
            Reset all to default
          </ActionButton>
          <Button type="submit" loading={pending}>
            Save all prices
          </Button>
        </div>
      </div>

      <ResultDetails state={state} />

      {sections.map((section) => (
        <Card key={section.id}>
          <div className="mb-3">
            <h2 className="font-semibold text-ink">{section.title}</h2>
            <p className="text-xs text-muted">{section.subtitle}</p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead className="border-b border-line text-xs text-muted uppercase">
                <tr>
                  <th className="py-2 pr-3 font-medium">Plan</th>
                  <th className="py-2 pr-3 font-medium">SKU</th>
                  <th className="py-2 pr-3 font-medium">Default</th>
                  <th className="py-2 pr-3 font-medium">Price (IDR)</th>
                  <th className="py-2 pr-3 font-medium">Preview</th>
                  <th className="py-2 text-right font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {section.items.map((item) => {
                  const value = prices[item.sku] ?? item.currentPrice;
                  const isCustom = value !== item.defaultPrice;
                  const valid = Number.isInteger(value) && value >= 1_000;
                  const perUnit = valid && item.unitCount > 0 ? Math.round(value / item.unitCount) : 0;

                  return (
                    <tr key={item.sku} className="align-middle">
                      <td className="py-2.5 pr-3">
                        <p className="font-semibold text-ink">{item.label}</p>
                        <p className="text-xs text-muted">{item.sublabel}</p>
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-xs text-muted">{item.sku}</td>
                      <td className="py-2.5 pr-3 whitespace-nowrap text-xs text-muted tabular-nums">
                        {rupiah(item.defaultPrice)}
                      </td>
                      <td className="py-2.5 pr-3">
                        <input
                          name={`price:${item.sku}`}
                          type="number"
                          min={1000}
                          max={1000000000}
                          step={1000}
                          required
                          value={value || ""}
                          onChange={(event) => setPrice(item.sku, event.target.value)}
                          className={`${inputClass} w-40 font-mono tabular-nums`}
                        />
                      </td>
                      <td className="py-2.5 pr-3 whitespace-nowrap text-xs tabular-nums">
                        {valid ? (
                          <>
                            <span className="font-semibold text-ink">{rupiah(value)}</span>
                            <span className="ml-1.5 text-muted">({usd(value)})</span>
                            <span className="block text-muted">
                              {rupiah(perUnit)} / {item.unitName}
                            </span>
                          </>
                        ) : (
                          <span className="text-bad">Min Rp1.000</span>
                        )}
                      </td>
                      <td className="py-2.5 text-right whitespace-nowrap">
                        {isCustom ? (
                          <div className="inline-flex items-center gap-2">
                            <Badge tone="blue">custom</Badge>
                            <button
                              type="button"
                              onClick={() => setPrice(item.sku, String(item.defaultPrice))}
                              className="text-xs font-semibold text-muted hover:text-ink hover:underline"
                            >
                              Reset
                            </button>
                          </div>
                        ) : (
                          <Badge tone="gray">default</Badge>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      ))}

      <div className="flex justify-end">
        <Button type="submit" loading={pending}>
          Save all prices
        </Button>
      </div>
    </form>
  );
}
