import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { can } from "@/lib/auth/permissions";
import { auditHref } from "@/lib/audit/filters";
import { formatDateTime, formatMoney } from "@/lib/format";
import { canRevoke, entitlementLabel, isOrderId, ORDER_NOTICES, orderStatusLabel, revokeReasonLabel } from "@/lib/orders/rules";
import { messageFor } from "@/lib/review/decision";
import { requireStaff } from "@/lib/server/auth/staff";
import { STAFF_ERRORS } from "@/lib/server/auth/staff-admin";
import { getOrder, orderParts } from "@/lib/server/orders";

export const metadata: Metadata = { title: "Order", referrer: "no-referrer" };

export default async function OrderPage({ params, searchParams }: { params: Promise<{ orderId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const staff = await requireStaff();
  if (!can(staff.role, "commerce.view")) notFound();
  const { orderId } = await params;
  if (!isOrderId(orderId)) notFound();
  const order = await getOrder(orderId);
  if (!order) notFound();
  const query = await searchParams;
  const notice = messageFor(query.notice, ORDER_NOTICES);
  const error = messageFor(query.error, STAFF_ERRORS);
  const parts = await orderParts(orderId, order.kind);
  const purchase = order.kind === "purchase";
  const revocable = can(staff.role, "commerce.revoke") && !!order.entitlementId
    && canRevoke({ status: order.entitlementStatus, buyerId: order.buyerId }, staff.prompyUserId);

  return (
    <section className="page review">
      <p><Link href="/orders" className="link-button">Back to orders</Link></p>
      <span className="eyebrow">ORDER · {orderStatusLabel(order.status).toUpperCase()}</span>
      <h1>{purchase ? order.promptTitle || order.promptSlug : "Wallet top-up"}</h1>
      <p className="muted">
        {formatMoney(order.amountMinor, order.currency)} · created {formatDateTime(order.createdAt)}{order.paidAt ? ` · paid ${formatDateTime(order.paidAt)}` : ""}
      </p>
      {notice ? <p role="status" className="form-notice">{notice}</p> : null}
      {error ? <p role="alert" className="form-error">{error}</p> : null}

      <h2>The order</h2>
      <ul className="plain-list">
        <li>Buyer: {order.buyerId ? <Link href={`/users/${order.buyerId}`}>{order.buyerHandle ? `@${order.buyerHandle}` : "member page"}</Link> : "the account was deleted"}</li>
        {purchase ? <li>Prompt: <Link href={`/prompts/${order.promptId}`}>{order.promptTitle || order.promptSlug}</Link> · version {order.revisionVersion} was bought</li> : null}
        <li>Status: {orderStatusLabel(order.status)}</li>
        <li>Gateway: {order.provider} · order id <span className="break">{order.providerOrderId ?? "none yet"}</span></li>
      </ul>

      <h2>Payments</h2>
      {parts.payments.length ? (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th scope="col">Created</th><th scope="col">Provider payment id</th><th scope="col">Status</th><th scope="col">Amount</th><th scope="col">Refunded</th><th scope="col">Method</th><th scope="col">Captured</th></tr></thead>
            <tbody>
              {parts.payments.map((p) => (
                <tr key={p.paymentId}>
                  <td className="nowrap">{formatDateTime(p.createdAt)}</td><td className="break">{p.providerPaymentId}</td>
                  <td>{p.status}{p.errorCode ? <span className="muted"> · {p.errorCode}</span> : null}</td>
                  <td className="nowrap">{formatMoney(p.amountMinor, p.currency)}</td><td className="nowrap">{formatMoney(p.refundedMinor, p.currency)}</td>
                  <td>{p.method ?? "-"}</td><td className="nowrap">{formatDateTime(p.capturedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="muted">No payment attempt has been recorded for this order.</p>}

      {purchase ? (<>
        <h2>Refunds</h2>
        {parts.refunds.length ? (
          <ul className="plain-list">
            {parts.refunds.map((r) => <li key={r.refundId} className="break">{formatMoney(r.amountMinor, order.currency)} · {r.status} · {formatDateTime(r.createdAt)} · {r.providerRefundId}{r.reason ? ` · ${r.reason}` : ""}</li>)}
          </ul>
        ) : <p className="muted">None. Prompy does not issue refunds; any shown here were made at the gateway.</p>}

        <h2>Access</h2>
        <p>
          {entitlementLabel(order.entitlementStatus)}
          {order.grantedAt ? ` · granted ${formatDateTime(order.grantedAt)}` : ""}
          {order.revokedAt ? ` · revoked ${formatDateTime(order.revokedAt)} (${revokeReasonLabel(order.revokeReason)})` : ""}
        </p>
        {!order.entitlementId ? <p className="muted">No access was granted: access starts only when the order is paid.</p> : null}
        {revocable && order.entitlementUpdatedAt ? (
          <p><Link href={`/orders/${order.orderId}/revoke`} className="link-button">Revoke access…</Link></p>
        ) : null}
        {order.entitlementStatus === "active" && order.buyerId === staff.prompyUserId ? <p className="muted">This is your own purchase; another admin has to handle it.</p> : null}

        <h2>Webhook events for this order</h2>
        {parts.webhooks.length ? (
          <ul className="plain-list">
            {parts.webhooks.map((w) => <li key={w.eventRowId} className="break">{w.eventType} · {w.status} · received {formatDateTime(w.receivedAt)}{w.processedAt ? ` · processed ${formatDateTime(w.processedAt)}` : ""}{w.error ? ` · ${w.error}` : ""}</li>)}
          </ul>
        ) : <p className="muted">No webhook event mentions this order.</p>}
        <p className="muted">Only the type, status and time are shown; the event contents are never displayed.</p>

        <h2>Audit trail</h2>
        {order.entitlementId ? <p><Link href={auditHref("entitlement", order.entitlementId)}>Actions staff took on this access</Link></p> : <p className="muted">Nothing to show: no access was granted.</p>}
      </>) : null}
    </section>
  );
}
