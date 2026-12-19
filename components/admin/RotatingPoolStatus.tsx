"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { RefreshIcon } from "@/components/icons";
import { Badge, Button, Card } from "@/components/ui";
import { apiFetch } from "@/lib/client/api";
import { formatGb, formatTime } from "@/lib/format";
import type { AdminRotatingPoolResponse } from "@/lib/public-types";

function reasonTone(reason: string): "red" | "yellow" | "gray" {
  if (reason.includes("bandwidth") || reason.includes("could not") || reason.includes("failed")) return "red";
  if (reason.includes("days left")) return "yellow";
  return "gray";
}

function formatDaysLeft(expiresAt?: number): string {
  if (!expiresAt) return "-";
  const diffMs = expiresAt - Date.now();
  if (diffMs <= 0) return "ended";
  const days = diffMs / 86_400_000;
  return days < 1 ? `${Math.max(1, Math.round(days * 24))}h left` : `${days.toFixed(1)}d left`;
}

export function RotatingPoolStatus({ enabledCount }: { enabledCount: number }) {
  const [data, setData] = useState<AdminRotatingPoolResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(enabledCount > 0);

  const load = useCallback(async (fresh = false) => {
    setLoading(true);
    setError(null);
    const result = await apiFetch<AdminRotatingPoolResponse>(`/api/admin/rotating/pool${fresh ? "?fresh=1" : ""}`);
    setLoading(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setData(result.data);
  }, []);

  useEffect(() => {
    if (enabledCount > 0) void load(false);
  }, [enabledCount, load]);

  if (enabledCount === 0) return null;

  const includedCount = data?.accounts.filter((a) => a.included).length ?? 0;

  return (
    <Card>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold text-ink">Rotating pool status</h2>
          <p className="text-xs text-muted">
            Active rule: enabled accounts with &lt; 7 days left in Webshare subscription and available bandwidth.
            {data && ` Updated ${formatTime(data.builtAt)}.`}
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={() => void load(true)} loading={loading}>
          {!loading && <RefreshIcon className="size-4" />} Refresh pool
        </Button>
      </div>

      {error ? (
        <p className="rounded-lg bg-bad-soft p-3 text-sm text-bad">{error}</p>
      ) : !data ? (
        <p className="rounded-lg bg-paper p-3 text-sm text-muted">Checking rotating pool accounts…</p>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2 text-xs">
            <Badge tone={data.totalProxies > 0 ? "green" : "red"}>{data.totalProxies} proxies active</Badge>
            <Badge tone="blue">
              {includedCount} / {data.accounts.length} enabled accounts included
            </Badge>
          </div>

          {data.accounts.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-xs">
                <thead className="border-b border-line text-muted uppercase">
                  <tr>
                    <th className="py-1.5 pr-3 font-medium">Account</th>
                    <th className="py-1.5 pr-3 font-medium">Status</th>
                    <th className="py-1.5 pr-3 font-medium">Term left</th>
                    <th className="py-1.5 pr-3 font-medium">Bandwidth</th>
                    <th className="py-1.5 font-medium">Detail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.accounts.map((item) => (
                    <tr key={item.id}>
                      <td className="py-2 pr-3 font-medium">
                        <Link href={`/admin/account/${item.id}`} className="text-brand-deep hover:underline">
                          {item.label}
                        </Link>
                      </td>
                      <td className="py-2 pr-3">
                        {item.included ? (
                          <Badge tone="green">included · {item.proxies} proxy</Badge>
                        ) : (
                          <Badge tone={reasonTone(item.reason)}>skipped</Badge>
                        )}
                      </td>
                      <td className="py-2 pr-3 whitespace-nowrap text-muted">{formatDaysLeft(item.expiresAt)}</td>
                      <td className="py-2 pr-3 whitespace-nowrap text-muted">
                        {typeof item.usedGb === "number" && typeof item.limitGb === "number"
                          ? item.limitGb > 0
                            ? `${formatGb(item.usedGb)} / ${formatGb(item.limitGb)}`
                            : `${formatGb(item.usedGb)} / Unlimited`
                          : "-"}
                      </td>
                      <td className="py-2 text-muted">{item.included ? "Contributing to pool" : item.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
