import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { can } from "@/lib/auth/permissions";
import { formatDateTime, formatMoney } from "@/lib/format";
import { entitlementLabel, ORDER_NOTICES, ORDER_PAGE_SIZE, ORDER_ENVIRONMENTS, ORDER_ENVIRONMENT_LABEL, ORDER_STATUSES, ORDER_STATUS_LABEL, orderQuery, orderStatusLabel, parseOrderFilters } from "@/lib/orders/rules";
import { messageFor } from "@/lib/review/decision";
import { requireStaff } from "@/lib/server/auth/staff";
import { STAFF_ERRORS } from "@/lib/server/auth/staff-admin";
import { anyLiveOrders, listOrders, statusCounts } from "@/lib/server/orders";
import { SubmitButton } from "@/components/submit-button";
import { FilterForm } from "@/components/filter-form";

export const metadata: Metadata = { title: "Orders" };

export default async function OrdersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const staff = await requireStaff();
  if (!can(staff.role, "commerce.view")) notFound();
  const query = await searchParams;
  const filters = parseOrderFilters(query);
  const [list, counts, live] = await Promise.all([listOrders(filters), statusCounts(filters), anyLiveOrders()]);
  const total = ORDER_STATUSES.reduce((sum, status) => sum + (counts[status] ?? 0), 0);
  const notice = messageFor(query.notice, ORDER_NOTICES);
  const error = messageFor(query.error, STAFF_ERRORS);

  return (
    <section className="page">
      <span className="eyebrow">ORDERS</span>
      <h1>Orders</h1>
      <p><Link href="/orders/topups" className="link-button">Wallet top-ups</Link>{" "}
        <Link href="/orders/webhooks" className="link-button">Webhook log</Link></p>
      <p className="muted">
        Every purchase, newest first. Every order is in exactly one status tab. Amounts are in the order&apos;s own currency. This page only reads: access is unlocked only by a verified paid order.
      </p>
      {!live ? <p className="form-notice">Payments are not live yet. Any order shown here is a test made with the gateway&apos;s sandbox, and is never counted as revenue.</p> : null}
      {notice ? <p role="status" className="form-notice">{notice}</p> : null}
      {error ? <p role="alert" className="form-error">{error}</p> : null}

      {filters.paidFrom ? (
        <p className="form-notice">
          Showing orders paid on or after {filters.paidFrom} (UTC), the same window as the overview tile.{" "}
          <Link href={`/orders${orderQuery(filters, { paidFrom: null, offset: 0 })}`}>Show every payment date</Link>
        </p>
      ) : null}

      <nav aria-label="Order status" className="tabs">
        <Link href={`/orders${orderQuery(filters, { status: null, offset: 0 })}`} aria-current={filters.status === null ? "page" : undefined} className="link-button">All ({total})</Link>
        {ORDER_STATUSES.map((status) => (
          <Link key={status} href={`/orders${orderQuery(filters, { status, offset: 0 })}`} aria-current={status === filters.status ? "page" : undefined} className="link-button">
            {ORDER_STATUS_LABEL[status]} ({counts[status] ?? 0})
          </Link>
        ))}
      </nav>

      <FilterForm>
        {filters.status ? <input type="hidden" name="status" value={filters.status} /> : null}
        {filters.paidFrom ? <input type="hidden" name="paidFrom" value={filters.paidFrom} /> : null}
        <label className="field"><span>Payments account</span>
          <select name="env" defaultValue={filters.env ?? ""}>
            <option value="">Live and test</option>
            {ORDER_ENVIRONMENTS.map((env) => <option key={env} value={env}>{ORDER_ENVIRONMENT_LABEL[env]}</option>)}
          </select>
        </label>
        <label className="field"><span>Buyer (handle or id)</span><input type="text" name="buyer" defaultValue={filters.buyer} maxLength={80} /></label>
        <label className="field"><span>Prompt (slug)</span><input type="text" name="prompt" defaultValue={filters.prompt} maxLength={80} /></label>
        <label className="field"><span>Provider order id</span><input type="text" name="ref" defaultValue={filters.ref} maxLength={80} /></label>
        <label className="field"><span>From (UTC)</span><input type="date" name="from" defaultValue={filters.from ?? ""} /></label>
        <label className="field"><span>To (UTC)</span><input type="date" name="to" defaultValue={filters.to ?? ""} /></label>
        <SubmitButton pendingText="Loading…">Filter</SubmitButton>
        <Link href={`/orders${filters.status ? `?status=${filters.status}` : ""}${filters.status && filters.paidFrom ? `&paidFrom=${filters.paidFrom}` : filters.paidFrom ? `?paidFrom=${filters.paidFrom}` : ""}`} className="link-button">Clear</Link>
      </FilterForm>

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr><th scope="col">Created</th><th scope="col">Buyer</th><th scope="col">Prompt</th><th scope="col">Amount</th><th scope="col">Status</th><th scope="col">Access</th><th scope="col">Provider order id</th><th scope="col"><span className="sr-only">Open</span></th></tr>
          </thead>
          <tbody>
            {list.rows.map((order) => (
              <tr key={order.orderId}>
                <td className="nowrap">{formatDateTime(order.createdAt)}</td>
                <td>{order.buyerId ? <Link href={`/users/${order.buyerId}`} prefetch={false}>{order.buyerHandle ? `@${order.buyerHandle}` : "member"}</Link> : "account deleted"}</td>
                <td className="break"><Link href={`/prompts/${order.promptId}`} prefetch={false}>{order.promptTitle || order.promptSlug}</Link></td>
                <td className="nowrap">{formatMoney(order.amountMinor, order.currency)}</td>
                <td>{orderStatusLabel(order.status)}{order.test ? <span className="muted"> · test order</span> : null}{order.paidAt ? <span className="muted"> · {formatDateTime(order.paidAt)}</span> : null}</td>
                <td>{entitlementLabel(order.entitlementStatus)}</td>
                <td className="break">{order.providerOrderId ?? "-"}</td>
                <td><Link href={`/orders/${order.orderId}`} prefetch={false}>Open</Link></td>
              </tr>
            ))}
            {list.rows.length === 0 ? <tr><td colSpan={8} className="muted">No orders{filters.status ? ` with status ${ORDER_STATUS_LABEL[filters.status].toLowerCase()}` : ""} match{filters.status ? "" : "es"} these filters.</td></tr> : null}
          </tbody>
        </table>
      </div>
      <p>
        {filters.offset > 0 ? <Link href={`/orders${orderQuery(filters, { offset: Math.max(0, filters.offset - ORDER_PAGE_SIZE) })}`} className="link-button">Previous {ORDER_PAGE_SIZE}</Link> : null}{" "}
        {list.more ? <Link href={`/orders${orderQuery(filters, { offset: filters.offset + ORDER_PAGE_SIZE })}`} className="link-button">Next {ORDER_PAGE_SIZE}</Link> : null}
      </p>
    </section>
  );
}
