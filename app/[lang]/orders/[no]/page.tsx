import type { Metadata } from "next";
import { kamus } from "@/lib/kamus";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { NotAvailable } from "@/components/customer/NotAvailable";
import { OrderDashboard } from "@/components/customer/OrderDashboard";
import { RotatingDashboard } from "@/components/customer/RotatingDashboard";
import { devConfigHint, getRotatingGatewayConfig } from "@/lib/env";
import { LoginNotice } from "@/components/customer/LoginNotice";
import { formatDate, formatDateTime } from "@/lib/format";
import { getClientIp } from "@/lib/ip";
import { customerPath } from "@/lib/links";
import { normalizeOrderNo, ORDER_NO_PATTERN, safeDecode } from "@/lib/order-no";
import { customerPlanLabel } from "@/lib/plan-type";
import { hitRateLimit, isRateLimited, RATE_LIMIT_MESSAGE } from "@/lib/rate-limit";
import { ACCESS_MESSAGES, GRACE_DAYS, resolveCustomerOrder } from "@/lib/services/customer";
import { resolveOrderAccess } from "@/lib/services/order-access";
import { getRotatingPool, poolCountries } from "@/lib/services/rotating";

export const dynamic = "force-dynamic";


export default async function OrderPage({ params }: { params: Promise<{ no: string }> }) {
  const k = await kamus();
  const raw = safeDecode((await params).no);
  const orderNo = normalizeOrderNo(raw);
  if (orderNo !== raw && ORDER_NO_PATTERN.test(orderNo)) redirect(customerPath(orderNo));

  const requestHeaders = await headers();
  const ip = getClientIp(requestHeaders);
  if (await isRateLimited("search", ip)) {
    return <NotAvailable icon="slow" title={k.dasbor.gagal.terlaluSering} body={RATE_LIMIT_MESSAGE} />;
  }

  let access;
  try {
    access = await resolveCustomerOrder(orderNo);
  } catch (error) {
    console.error("[pesanan] gagal membaca pesanan", error);
    return (
      <NotAvailable
        icon="alert"
        title={k.dasbor.gagal.adaMasalah}
        body={devConfigHint(error) ?? k.dasbor.gagal.adaMasalahIsi}
      />
    );
  }

  if (!access.ok) {
    if (access.reason === "not_found") await hitRateLimit("search", ip);
    const message = ACCESS_MESSAGES[access.reason];
    return (
      <NotAvailable
        icon={message.icon}
        title={message.title}
        body={message.body}
        orderNo={access.reason === "not_found" ? undefined : orderNo}
      />
    );
  }

  const { order, account, expired, daysLeft } = access.ctx;
  const graceEndsAt = new Date(new Date(order.expires_at).getTime() + GRACE_DAYS * 86_400_000).toISOString();

  // Akun customer: wajib masuk setelah tanggal yang ditetapkan admin.
  const akses = await resolveOrderAccess(order);
  if (akses.gate === "login") redirect(`/account/login?next=${encodeURIComponent(customerPath(order.shopee_order_no))}`);
  if (akses.gate === "claim") redirect(`/account/claim?pesanan=${encodeURIComponent(order.shopee_order_no)}`);
  if (akses.gate === "other") {
    return (
      <NotAvailable
        icon="alert"
        title={k.dasbor.gagal.pesananLain}
        body={k.dasbor.gagal.pesananLainIsi}
        orderNo={order.shopee_order_no}
      />
    );
  }

  const backHref = akses.mine ? "/account" : "/";
  const backLabel = akses.mine ? "All my orders" : "Check another order";
  const notice = !akses.mine ? <LoginNotice orderNo={order.shopee_order_no} /> : null;

  // Pesanan rotating: tampilkan endpoint + kunci API, bukan daftar proxy tetap.
  if (order.order_type === "rotating" && order.api_key) {
    const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "";
    const proto = requestHeaders.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");

    let poolSize = 0;
    let countries: { code: string; count: number }[] = [];
    try {
      const pool = await getRotatingPool({ category: order.rotating_pool });
      poolSize = pool.proxies.length;
      countries = poolCountries(pool);
    } catch (error) {
      console.error("[pesanan] pool rotating gagal dimuat", error);
    }

    return (
      <>
      {notice}
      <RotatingDashboard
        orderNo={order.shopee_order_no}
        namaCustomer={order.nama_customer}
        expiresAtLabel={formatDateTime(order.expires_at)}
        expiresDateShort={formatDate(order.expires_at)}
        graceEndsLabel={formatDate(graceEndsAt)}
        daysLeft={daysLeft}
        expired={expired}
        apiKey={order.api_key}
        baseUrl={`${proto}://${host}`}
        ratePerMinute={order.rate_per_minute}
        poolSize={poolSize}
        countries={countries}
        bandwidthLimitGb={order.rotating_bandwidth_gb ?? undefined}
        bandwidthUsedBytes={order.rotating_bytes_used}
        proxyScheme={order.rotating_bandwidth_gb ? getRotatingGatewayConfig()?.scheme : undefined}
        backHref={backHref}
        backLabel={backLabel}
      />
      </>
    );
  }

  // Customer cukup melihat Datacenter atau Residential (null jika info plan belum tersinkron).
  const isPooledStatic = order.order_type === "static_pool";
  const jenisProxy = isPooledStatic ? "Datacenter" : customerPlanLabel(account);

  return (
    <>
    {notice}
    <OrderDashboard
      orderNo={order.shopee_order_no}
      namaCustomer={order.nama_customer}
      expiresAtLabel={formatDateTime(order.expires_at)}
      expiresDateShort={formatDate(order.expires_at)}
      graceEndsLabel={formatDate(graceEndsAt)}
      daysLeft={daysLeft}
      expired={expired}
      jenisProxy={jenisProxy}
      initialReplaceUsed={order.replace_used}
      initialReplaceQuota={order.replace_quota}
      isPooledStatic={isPooledStatic}
      backHref={backHref}
      backLabel={backLabel}
    />
    </>
  );
}

export async function generateMetadata(): Promise<Metadata> {
  const k = await kamus();
  return { title: k.dasbor.meta, robots: { index: false, follow: false } };
}
