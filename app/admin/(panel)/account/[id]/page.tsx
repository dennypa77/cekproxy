import Link from "next/link";
import { notFound } from "next/navigation";
import { checkAccountAction, extendOrderAction, updateAccountAction } from "@/app/admin/actions";
import { AccountBandwidth } from "@/components/admin/AccountBandwidth";
import { ActionButton } from "@/components/admin/ActionButton";
import { EditAccountForm } from "@/components/admin/EditAccountForm";
import { ExtendOrderForm } from "@/components/admin/OrderForms";
import { ChevronLeftIcon } from "@/components/icons";
import { Badge, Card } from "@/components/ui";
import { db } from "@/lib/db";
import { formatDateTime, maskSecret } from "@/lib/format";
import { planDetail, planLabel } from "@/lib/plan-type";
import { requireAdmin } from "@/lib/session";

export const metadata = { title: "Edit Account" };
export const maxDuration = 60;

export default async function EditAccountPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  const repo = db();
  const account = await repo.getAccount(id);
  if (!account) notFound();
  const order = (await repo.listOrders()).find((o) => o.account_id === id);

  return (
    <div className="max-w-2xl space-y-4">
      <Link href="/admin/account" className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
        <ChevronLeftIcon className="size-4" /> Back to account pool
      </Link>

      <Card>
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-lg font-bold text-ink">{account.label}</h1>
            <p className="text-sm text-muted">
              Created {formatDateTime(account.created_at)} · <Badge>{account.status}</Badge>
            </p>
            <p className="mt-1 text-sm">
              Order:{" "}
              {order ? (
                <Link href={`/admin/orders/${order.id}`} className="font-mono text-brand-deep hover:underline">
                  {order.shopee_order_no}
                </Link>
              ) : (
                "-"
              )}
            </p>
            <p className="mt-1 text-sm">
              Type: <b>{planLabel(account)}</b>
              {planDetail(account) ? ` · ${planDetail(account)}` : ""}
            </p>
            <p className="mt-1 text-sm">
              Bandwidth: <AccountBandwidth accountId={account.id} />
            </p>
          </div>
          <ActionButton action={checkAccountAction.bind(null, account.id)} size="sm">
            Recheck API key
          </ActionButton>
        </div>

        <EditAccountForm
          action={updateAccountAction.bind(null, account.id)}
          account={{
            label: account.label,
            email: account.email,
            catatan: account.catatan,
            maskedKey: maskSecret(account.api_key),
            rotating_enabled: account.rotating_enabled,
            rotating_reserve_gb: account.rotating_reserve_gb,
          }}
        />
      </Card>
      {order && (
        <Card>
          <h2 className="mb-3 font-semibold text-ink">Extend linked order</h2>
          <ExtendOrderForm action={extendOrderAction.bind(null, order.id)} />
        </Card>
      )}
    </div>
  );
}
