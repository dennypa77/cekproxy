import Link from "next/link";
import { AddRotatingOrderForm } from "@/components/admin/AddRotatingOrderForm";
import { AddStaticPoolOrderForm } from "@/components/admin/AddStaticPoolOrderForm";
import { AddOrderForm } from "@/components/admin/OrderForms";
import { SearchIcon } from "@/components/icons";
import { Badge, Button, buttonClass, Card, cn, inputClass } from "@/components/ui";
import { db } from "@/lib/db";
import { checkoutEnabled, getRotatingGatewayConfig } from "@/lib/env";
import { daysLeft, formatDateTime, jakartaDateInput } from "@/lib/format";
import { customerPath } from "@/lib/links";
import { normalizeOrderNo } from "@/lib/order-no";
import { matchesFilter, ORDER_FILTERS, orderState, type OrderFilter } from "@/lib/order-status";
import { rupiah } from "@/lib/pricing";
import { getCatalog, resolveOrderPlan } from "@/lib/services/pricing";
import { requireAdmin } from "@/lib/session";

export const metadata = { title: "Orders" };

const STATE_BADGE = {
  aktif: { tone: "green", label: "Active" },
  akan_expired: { tone: "yellow", label: "Expiring soon" },
  expired: { tone: "red", label: "Expired" },
  nonaktif: { tone: "gray", label: "Inactive" },
} as const;

export default async function OrdersPage({ searchParams }: { searchParams: Promise<{ q?: string; filter?: string }> }) {
  await requireAdmin();
  const params = await searchParams;
  const q = (params.q ?? "").trim();
  const filter = (ORDER_FILTERS.some((f) => f.value === params.filter) ? params.filter : "semua") as OrderFilter;

  const repo = db();
  const [orders, accounts, customers, catalog, invoices, slotCounts] = await Promise.all([
    repo.listOrders(),
    repo.listAccounts(),
    repo.listCustomers(),
    getCatalog(),
    checkoutEnabled() ? repo.listInvoices() : Promise.resolve([]),
    repo.countStaticPoolSlotsByOrder(),
  ]);
  const dcPrices = catalog.semuaPaket
    .filter((p) => p.kategoriId === "datacenter")
    .map((p) => ({ ip: p.ip, bandwidthGb: p.bandwidthGb, hargaRp: p.hargaRp }));
  const accountById = new Map(accounts.map((a) => [a.id, a]));
  const customerById = new Map(customers.map((c) => [c.id, c]));
  const invoiceSkuByOrder = new Map(
    invoices
      .filter((inv) => inv.order_id && inv.status === "disetujui")
      .map((inv) => [inv.order_id as string, inv.paket_sku]),
  );
  const now = Date.now();

  const needle = q.toLowerCase();
  const normalizedNeedle = normalizeOrderNo(q);
  const filtered = orders.filter((order) => {
    if (!matchesFilter(order, filter, now)) return false;
    if (!needle) return true;
    const account = order.account_id ? accountById.get(order.account_id) : undefined;
    const pemilik = order.customer_id ? customerById.get(order.customer_id) : undefined;
    return (
      order.shopee_order_no.includes(normalizedNeedle) ||
      (order.nama_customer ?? "").toLowerCase().includes(needle) ||
      (order.catatan ?? "").toLowerCase().includes(needle) ||
      (account?.label ?? "").toLowerCase().includes(needle) ||
      (account?.email ?? "").toLowerCase().includes(needle) ||
      (pemilik?.nama ?? "").toLowerCase().includes(needle) ||
      (pemilik?.wa_number ?? "").includes(needle.replace(/\D/g, ""))
    );
  });

  const availableAccounts = accounts
    .filter((a) => a.status === "available")
    .map((a) => ({ id: a.id, label: a.label, email: a.email }));

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-bold text-ink">Orders</h1>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <h2 className="mb-3 font-semibold text-ink">Add static order (1 account)</h2>
          <AddOrderForm accounts={availableAccounts} defaultDate={jakartaDateInput(30)} />
        </Card>
        <Card>
          <h2 className="mb-3 font-semibold text-ink">Add rotating order (pool)</h2>
          <AddRotatingOrderForm defaultDate={jakartaDateInput(30)} gatewayConfigured={Boolean(getRotatingGatewayConfig())} />
        </Card>
      </div>

      <Card>
        <div className="mb-3">
          <h2 className="font-semibold text-ink">Add static datacenter order (from pool)</h2>
          <p className="text-xs text-muted">
            Allocate dedicated static IPs from healthy datacenter pool accounts with metered 250 GB / 1.000 GB
            bandwidth, region selection, and automatic same-region failover.
          </p>
        </div>
        <AddStaticPoolOrderForm gatewayConfigured={Boolean(getRotatingGatewayConfig())} dcPrices={dcPrices} />
      </Card>

      <Card>
        <form className="mb-4 flex flex-col gap-2 sm:flex-row" method="get">
          <input
            name="q"
            defaultValue={q}
            placeholder="Search order number, name, account, notes…"
            className={inputClass}
          />
          <input type="hidden" name="filter" value={filter} />
          <Button type="submit" variant="secondary">
            <SearchIcon className="size-4" /> Search
          </Button>
        </form>

        <div className="mb-4 flex gap-1.5 overflow-x-auto pb-1">
          {ORDER_FILTERS.map((option) => (
            <Link
              key={option.value}
              href={`/admin/orders?filter=${option.value}${q ? `&q=${encodeURIComponent(q)}` : ""}`}
              className={cn(
                "rounded-full border-2 px-3 py-1 text-sm font-bold whitespace-nowrap transition",
                filter === option.value
                  ? "border-ink bg-ink text-paper"
                  : "border-ink/20 bg-surface hover:border-ink",
              )}
            >
              {option.label}
            </Link>
          ))}
        </div>

        {filtered.length === 0 ? (
          <p className="rounded-lg bg-paper p-3 text-sm text-muted">No matching orders.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1120px] text-left text-sm">
              <thead className="border-b border-line text-xs text-muted uppercase">
                <tr>
                  <th className="py-2 pr-3 font-medium">Order No.</th>
                  <th className="py-2 pr-3 font-medium">Customer</th>
                  <th className="py-2 pr-3 font-medium">Account</th>
                  <th className="py-2 pr-3 font-medium">Plan &amp; Price</th>
                  <th className="py-2 pr-3 font-medium">Customer account</th>
                  <th className="py-2 pr-3 font-medium">Expires</th>
                  <th className="py-2 pr-3 font-medium">Replace / Limit</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  <th className="py-2 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {filtered.map((order) => {
                  const state = orderState(order, now);
                  const badge = STATE_BADGE[state];
                  const account = order.account_id ? accountById.get(order.account_id) : undefined;
                  const rotating = order.order_type === "rotating";
                  const staticPool = order.order_type === "static_pool";
                  const slotCount = slotCounts[order.id] ?? 0;
                  const pemilik = order.customer_id ? customerById.get(order.customer_id) : undefined;
                  const plan = resolveOrderPlan(order, account, catalog, invoiceSkuByOrder.get(order.id), slotCount);
                  return (
                    <tr key={order.id}>
                      <td className="py-2.5 pr-3 font-mono">
                        <Link href={`/admin/orders/${order.id}`} className="text-brand-deep hover:underline">
                          {order.shopee_order_no}
                        </Link>
                        {rotating && (
                          <span className="ml-2 align-middle">
                            <Badge tone="blue">Rotating</Badge>
                          </span>
                        )}
                        {staticPool && (
                          <span className="ml-2 align-middle">
                            <Badge tone="yellow">Static Pool</Badge>
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 pr-3">{order.nama_customer ?? "-"}</td>
                      <td className="py-2.5 pr-3">
                        {rotating ? (
                          <span className="text-muted">Rotating pool</span>
                        ) : staticPool ? (
                          <span className="text-muted">DC pool ({slotCount} IP)</span>
                        ) : account ? (
                          account.label
                        ) : (
                          <span className="text-bad">Not linked</span>
                        )}
                      </td>
                      <td className="py-2.5 pr-3">
                        <span className="font-medium text-ink">{plan.name}</span>
                        <span className="block text-xs text-muted">
                          {plan.priceRp ? `${rupiah(plan.priceRp)} / ${plan.durationDays}d` : plan.specLabel}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3">
                        {pemilik ? (
                          <span className="text-ink">{pemilik.nama}</span>
                        ) : order.claim_code ? (
                          <Badge tone="yellow">code ready</Badge>
                        ) : (
                          <Badge>not claimed</Badge>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 whitespace-nowrap">
                        {formatDateTime(order.expires_at)}
                        {state !== "expired" && state !== "nonaktif" && (
                          <span className="block text-xs text-muted">{daysLeft(order.expires_at, now)} days left</span>
                        )}
                      </td>
                      <td className="py-2.5 pr-3">
                        {rotating ? (
                          <span className="text-muted">{order.rate_per_minute}/min</span>
                        ) : (
                          `${order.replace_used} / ${order.replace_quota}`
                        )}
                      </td>
                      <td className="py-2.5 pr-3">
                        <Badge tone={badge.tone}>{badge.label}</Badge>
                      </td>
                      <td className="py-2.5">
                        <div className="flex justify-end gap-1.5">
                          <Link href={`/admin/orders/${order.id}`} className={buttonClass("secondary", "xs")}>
                            Manage
                          </Link>
                          <a href={customerPath(order.shopee_order_no)} target="_blank" className={buttonClass("ghost", "xs")}>
                            Customer page ↗
                          </a>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
