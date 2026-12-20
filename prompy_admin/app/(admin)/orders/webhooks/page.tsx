import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { can } from "@/lib/auth/permissions";
import { formatDateTime } from "@/lib/format";
import { parseWebhookStatus, WEBHOOK_STATUSES, WEBHOOK_STATUS_LABEL } from "@/lib/orders/webhooks";
import { decodeCursor, encodeCursor } from "@/lib/review/queue";
import { requireStaff } from "@/lib/server/auth/staff";
import { listWebhooks, webhookCounts } from "@/lib/server/webhooks";

export const metadata: Metadata = { title: "Webhook log" };

export default async function WebhooksPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const staff = await requireStaff();
  if (!can(staff.role, "commerce.view")) notFound();
  const query = await searchParams;
  const status = parseWebhookStatus(query.status);
  const before = decodeCursor(Array.isArray(query.before) ? query.before[0] : query.before);
  const [{ rows, next }, counts] = await Promise.all([listWebhooks(status, before), webhookCounts()]);
  const base = status ? `/orders/webhooks?status=${status}` : "/orders/webhooks";

  return (
    <section className="page">
      <span className="eyebrow">ORDERS</span>
      <h1>Webhook log</h1>
      <p className="muted">
        Payment notifications from the gateway, newest first. Only a summary is kept here, never the message itself.
        A repeat delivery is one row. An error starting with &quot;flag:&quot; needs a look.
      </p>
      <p><Link href="/orders" className="link-button">Back to orders</Link></p>
      <nav aria-label="Webhook status" className="tabs">
        <Link href="/orders/webhooks" aria-current={status === null ? "page" : undefined} className="link-button">All</Link>
        {WEBHOOK_STATUSES.map((value) => (
          <Link key={value} href={`/orders/webhooks?status=${value}`} aria-current={value === status ? "page" : undefined} className="link-button">
            {WEBHOOK_STATUS_LABEL[value]} ({counts[value] ?? 0})
          </Link>
        ))}
      </nav>
      {rows.length ? (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th scope="col">Received</th><th scope="col">Gateway</th><th scope="col">Event</th><th scope="col">Status</th><th scope="col">Error</th><th scope="col">Order</th></tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.eventRowId}>
                  <td className="nowrap">{formatDateTime(row.receivedAt)}</td>
                  <td>{row.provider}</td>
                  <td className="break">{row.eventType}</td>
                  <td>{WEBHOOK_STATUS_LABEL[row.status] ?? row.status}</td>
                  <td className="break">{row.error}</td>
                  <td>{row.orderId ? <Link href={`/orders/${row.orderId}`} prefetch={false}>Open</Link> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="muted">No notification{status ? " has this status" : " yet"}.</p>}
      <p>
        {before ? <Link href={base} className="link-button">First page </Link> : null}
        {next ? <Link href={`${base}${status ? "&" : "?"}before=${encodeCursor(next)}`} className="link-button">Next</Link> : null}
      </p>
    </section>
  );
}
