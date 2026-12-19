import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { can } from "@/lib/auth/permissions";
import { formatDateTime, formatMoney } from "@/lib/format";
import { canRevoke, isOrderId, orderStatusLabel, REVOKE_REASONS, REVOKE_REASON_LABEL } from "@/lib/orders/rules";
import { messageFor } from "@/lib/review/decision";
import { hasFreshCode, requireStaff } from "@/lib/server/auth/staff";
import { STAFF_ERRORS } from "@/lib/server/auth/staff-admin";
import { getOrder } from "@/lib/server/orders";
import { revokeEntitlementAction } from "../../actions";
import { SubmitButton } from "@/components/submit-button";

export const metadata: Metadata = { title: "Revoke access", referrer: "no-referrer" };

export default async function RevokePage({ params, searchParams }: { params: Promise<{ orderId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const staff = await requireStaff();
  if (!can(staff.role, "commerce.revoke")) notFound();
  const { orderId } = await params;
  if (!isOrderId(orderId)) notFound();
  const order = await getOrder(orderId);
  if (!order) notFound();
  const allowed = !!order.entitlementId && !!order.entitlementUpdatedAt && canRevoke({ status: order.entitlementStatus, buyerId: order.buyerId }, staff.prompyUserId);
  const error = messageFor((await searchParams).error, STAFF_ERRORS);
  const fresh = hasFreshCode(staff);
  const here = `/orders/${orderId}/revoke`;

  return (
    <section className="page review">
      <p><Link href={`/orders/${orderId}`} className="link-button">Back to the order</Link></p>
      <span className="eyebrow">REVOKE ACCESS</span>
      <h1>Revoke access to {order.promptTitle || order.promptSlug}</h1>
      <p className="muted">
        {order.buyerHandle ? `@${order.buyerHandle}` : "A member"} · {formatMoney(order.amountMinor, order.currency)} · order {orderStatusLabel(order.status).toLowerCase()}{order.paidAt ? ` ${formatDateTime(order.paidAt)}` : ""}
      </p>
      {error ? <p role="alert" className="form-error">{error}</p> : null}
      {!fresh ? (
        <p className="form-notice">
          This needs a fresh code. <Link href={`/step-up?next=${encodeURIComponent(here)}`}>Confirm with an emailed code</Link> first; what you chose here is not kept.
        </p>
      ) : null}
      {!allowed ? <p className="form-error">This access cannot be revoked: it is already revoked, does not exist, or is your own purchase.</p> : null}

      {allowed && order.entitlementId && order.entitlementUpdatedAt ? (
        <>
          <h2>What happens</h2>
          <ul className="plain-list">
            <li>The buyer can no longer open this prompt&apos;s full text. It locks again in the app straight away.</li>
            <li>The order stays paid and nothing is refunded: Prompy does not issue refunds. Any refund is made at the payment gateway.</li>
            <li>Revoking cannot be undone here. The buyer would need to pay again, with a new order.</li>
            <li>The action is written to the audit log with the reason you pick.</li>
          </ul>
          <form action={revokeEntitlementAction} className="form decision">
            <input type="hidden" name="target" value={order.entitlementId} />
            <input type="hidden" name="order" value={order.orderId} />
            <input type="hidden" name="expected" value={order.entitlementUpdatedAt.toISOString()} />
            <label className="field"><span>Reason</span>
              <select name="reason" required defaultValue="">
                <option value="" disabled>Choose a reason</option>
                {REVOKE_REASONS.map((reason) => <option key={reason} value={reason}>{REVOKE_REASON_LABEL[reason]}</option>)}
              </select>
            </label>
            <label className="check"><input type="checkbox" name="confirm" value="yes" required /> I understand the effects above.</label>
            <SubmitButton className="button danger" disabled={!fresh}>Revoke access</SubmitButton>
          </form>
        </>
      ) : null}
    </section>
  );
}
