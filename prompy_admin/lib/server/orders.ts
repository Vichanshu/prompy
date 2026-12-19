import "server-only";

import { db } from "@/lib/db";
import { Prisma } from "@/lib/generated/prisma/client";

import { ORDER_PAGE_SIZE, sumByCurrency, type OrderFilters } from "../orders/rules";

/**
 * Reads for the orders pages (from the admin views, never the raw tables) and the one audited
 * change, revoking an entitlement (a database function that checks the actor, locks the row,
 * refuses a stale change and writes the audit entry). The admin role has no write grant on any
 * commerce table, and no function here can grant access: access comes only from a verified
 * paid order. Money is minor units; the pages format it with `formatMoney`.
 */
type Row = Record<string, unknown>;
const n = (value: unknown): number => Number(value ?? 0);
const str = (value: unknown): string | null => (value == null ? null : String(value));

/** The WHERE conditions for the filters, leaving the status out when asked (for the per-status counts). */
function conditions(f: OrderFilters, withStatus: boolean): Prisma.Sql[] {
  const where: Prisma.Sql[] = [];
  if (withStatus && f.status) where.push(Prisma.sql`"status"::text = ${f.status}`);
  if (f.from) where.push(Prisma.sql`"created_at" >= (${f.from}::date)::timestamp AT TIME ZONE 'UTC'`);
  if (f.to) where.push(Prisma.sql`"created_at" < ((${f.to}::date + 1)::timestamp AT TIME ZONE 'UTC')`);
  if (f.paidFrom) where.push(Prisma.sql`"paid_at" >= (${f.paidFrom}::date)::timestamp AT TIME ZONE 'UTC'`);
  if (f.buyer) where.push(Prisma.sql`("buyer_id" = ${f.buyer} OR lower("buyer_handle") = lower(${f.buyer}))`);
  if (f.prompt) where.push(Prisma.sql`"prompt_slug" = ${f.prompt}`);
  if (f.env) where.push(Prisma.sql`"environment" = ${f.env}`);
  if (f.ref) where.push(Prisma.sql`"provider_order_id" = ${f.ref}`);
  return where;
}
const whereSql = (where: Prisma.Sql[]) => (where.length ? Prisma.sql`WHERE ${Prisma.join(where, " AND ")}` : Prisma.empty);

export type OrderRow = {
  orderId: string; buyerId: string | null; buyerHandle: string | null; promptId: string; promptSlug: string; promptTitle: string | null;
  amountMinor: number; currency: string; status: string; providerOrderId: string | null; paidAt: Date | null; createdAt: Date; entitlementStatus: string | null; test: boolean;
};
const toRow = (r: Row): OrderRow => ({
  orderId: String(r.order_id), buyerId: str(r.buyer_id), buyerHandle: str(r.buyer_handle), promptId: String(r.prompt_id), promptSlug: String(r.prompt_slug),
  promptTitle: str(r.prompt_title), amountMinor: n(r.amount_minor), currency: String(r.currency), status: String(r.status), providerOrderId: str(r.provider_order_id),
  paidAt: (r.paid_at as Date | null) ?? null, createdAt: r.created_at as Date, entitlementStatus: str(r.entitlement_status),
  test: r.environment !== "live",
});
const ORDER_COLUMNS = Prisma.sql`"order_id", "buyer_id", "buyer_handle", "prompt_id", "prompt_slug", "prompt_title", "amount_minor", "currency", "status"::text AS "status",
  "provider_order_id", "paid_at", "created_at", "entitlement_status"::text AS "entitlement_status", "environment"`;

/** One page of orders, newest first. `more` says whether another page follows. */
export async function listOrders(f: OrderFilters): Promise<{ rows: OrderRow[]; more: boolean }> {
  const rows = await db.$queryRaw<Row[]>`
    SELECT ${ORDER_COLUMNS} FROM "admin_order_overview" ${whereSql(conditions(f, true))}
     ORDER BY "created_at" DESC, "order_id" DESC OFFSET ${f.offset} LIMIT ${ORDER_PAGE_SIZE + 1}`;
  return { rows: rows.slice(0, ORDER_PAGE_SIZE).map(toRow), more: rows.length > ORDER_PAGE_SIZE };
}

/** How many orders are in each status for the other filters, so every tab shows its count and the tabs add up to All. */
export async function statusCounts(f: OrderFilters): Promise<Record<string, number>> {
  const rows = await db.$queryRaw<{ status: string; n: number }[]>`
    SELECT "status"::text AS "status", count(*)::int AS n FROM "admin_order_overview" ${whereSql(conditions(f, false))} GROUP BY 1`;
  return Object.fromEntries(rows.map((r) => [r.status, r.n]));
}

/** Whether any live order exists, to tell "payments are not live yet" from "nothing matches these filters". */
export async function anyLiveOrders(): Promise<boolean> {
  const rows = await db.$queryRaw<{ one: number }[]>`SELECT 1 AS one FROM "admin_order_overview" WHERE "environment" = 'live' LIMIT 1`;
  return rows.length > 0;
}

export type OrderDetail = OrderRow & {
  provider: string; revisionId: string; revisionVersion: number; entitlementId: string | null; grantedAt: Date | null; revokedAt: Date | null; revokeReason: string | null;
  entitlementUpdatedAt: Date | null; paymentCount: number;
};
export async function getOrder(orderId: string): Promise<OrderDetail | null> {
  const rows = await db.$queryRaw<Row[]>`
    SELECT ${ORDER_COLUMNS}, "provider", "revision_id", "revision_version", "entitlement_id", "granted_at", "revoked_at", "revoke_reason",
           "entitlement_updated_at", "payment_count"
      FROM "admin_order_overview" WHERE "order_id" = ${orderId}::uuid`;
  const r = rows[0];
  if (!r) return null;
  return {
    ...toRow(r), provider: String(r.provider), revisionId: String(r.revision_id), revisionVersion: n(r.revision_version), entitlementId: str(r.entitlement_id),
    grantedAt: (r.granted_at as Date | null) ?? null, revokedAt: (r.revoked_at as Date | null) ?? null, revokeReason: str(r.revoke_reason),
    entitlementUpdatedAt: (r.entitlement_updated_at as Date | null) ?? null, paymentCount: n(r.payment_count),
  };
}

export type PaymentRow = { paymentId: string; providerPaymentId: string; status: string; amountMinor: number; currency: string; method: string | null; errorCode: string | null; capturedAt: Date | null; createdAt: Date; refundedMinor: number };
export type RefundRow = { refundId: string; providerRefundId: string; amountMinor: number; status: string; reason: string | null; createdAt: Date };
export type WebhookRow = { eventRowId: string; provider: string; eventType: string; status: string; error: string | null; receivedAt: Date; processedAt: Date | null };

/** The payments, refunds and webhook events of one order (newest webhook events first, at most 20). */
export async function orderParts(orderId: string): Promise<{ payments: PaymentRow[]; refunds: RefundRow[]; webhooks: WebhookRow[] }> {
  const [payments, refunds, webhooks] = await Promise.all([
    db.$queryRaw<Row[]>`
      SELECT "payment_id", "provider_payment_id", "status"::text AS "status", "amount_minor", "currency", "method", "error_code", "captured_at", "created_at", "refunded_minor"
        FROM "admin_payment_log" WHERE "order_id" = ${orderId}::uuid ORDER BY "created_at", "payment_id"`,
    db.$queryRaw<Row[]>`
      SELECT "refund_id", "provider_refund_id", "amount_minor", "status"::text AS "status", "reason", "created_at"
        FROM "admin_refund_log" WHERE "order_id" = ${orderId}::uuid ORDER BY "created_at", "refund_id"`,
    db.$queryRaw<Row[]>`
      SELECT "event_row_id", "provider", "event_type", "status", "error", "received_at", "processed_at"
        FROM "admin_order_webhooks" WHERE "order_id" = ${orderId}::uuid ORDER BY "received_at" DESC, "event_row_id" DESC LIMIT 20`,
  ]);
  return {
    payments: payments.map((r) => ({
      paymentId: String(r.payment_id), providerPaymentId: String(r.provider_payment_id), status: String(r.status), amountMinor: n(r.amount_minor), currency: String(r.currency),
      method: str(r.method), errorCode: str(r.error_code), capturedAt: (r.captured_at as Date | null) ?? null, createdAt: r.created_at as Date, refundedMinor: n(r.refunded_minor),
    })),
    refunds: refunds.map((r) => ({
      refundId: String(r.refund_id), providerRefundId: String(r.provider_refund_id), amountMinor: n(r.amount_minor), status: String(r.status), reason: str(r.reason), createdAt: r.created_at as Date,
    })),
    webhooks: webhooks.map((r) => ({
      eventRowId: String(r.event_row_id), provider: String(r.provider), eventType: String(r.event_type), status: String(r.status), error: str(r.error),
      receivedAt: r.received_at as Date, processedAt: (r.processed_at as Date | null) ?? null,
    })),
  };
}

export type PromptSales = { tests: number; orders: number; paid: number; activeAccess: number; revokedAccess: number; revenue: { currency: string; amountMinor: number }[] };
/** Live orders, paid orders, access grants and the money paid for one prompt (per currency). Test orders are only counted apart. */
export async function promptSales(promptId: string): Promise<PromptSales> {
  const all = await db.$queryRaw<{ status: string; entitlement_status: string | null; currency: string; amount_minor: number; environment: string }[]>`
    SELECT "status"::text AS "status", "entitlement_status"::text AS "entitlement_status", "currency", "amount_minor", "environment"
      FROM "admin_order_overview" WHERE "prompt_id" = ${promptId}::uuid`;
  const rows = all.filter((r) => r.environment === "live");
  const paid = rows.filter((r) => r.status === "paid");
  return {
    tests: all.length - rows.length, orders: rows.length, paid: paid.length,
    activeAccess: rows.filter((r) => r.entitlement_status === "active").length,
    revokedAccess: rows.filter((r) => r.entitlement_status === "revoked").length,
    revenue: sumByCurrency(paid.map((r) => ({ currency: r.currency, amountMinor: r.amount_minor }))),
  };
}

export type OrderTiles = { tests: number; total: number; byStatus: Record<string, number>; paid30: number; revenue30: { currency: string; amountMinor: number }[]; revenueAll: { currency: string; amountMinor: number }[]; activeAccess: number; revokedAccess: number };
/**
 * The overview's orders and revenue numbers, counted from the order view on each load. `since`
 * starts the recent window. Live orders only: sandbox ones are test money and appear only in `tests`.
 */
export async function orderTiles(since: Date): Promise<OrderTiles> {
  const [statuses, money, access, tests] = await Promise.all([
    db.$queryRaw<{ status: string; n: number }[]>`SELECT "status"::text AS "status", count(*)::int AS n FROM "admin_order_overview" WHERE "environment" = 'live' GROUP BY 1`,
    db.$queryRaw<{ currency: string; all_minor: number; recent_minor: number; recent_n: number }[]>`
      SELECT "currency", coalesce(sum("amount_minor"), 0)::bigint AS all_minor,
             coalesce(sum("amount_minor") FILTER (WHERE "paid_at" >= ${since}), 0)::bigint AS recent_minor,
             (count(*) FILTER (WHERE "paid_at" >= ${since}))::int AS recent_n
        FROM "admin_order_overview" WHERE "status"::text = 'paid' AND "environment" = 'live' GROUP BY 1 ORDER BY 1`,
    db.$queryRaw<{ active: number; revoked: number }[]>`
      SELECT (count(*) FILTER (WHERE "entitlement_status"::text = 'active'))::int AS active, (count(*) FILTER (WHERE "entitlement_status"::text = 'revoked'))::int AS revoked
        FROM "admin_order_overview" WHERE "environment" = 'live'`,
    db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM "admin_order_overview" WHERE "environment" <> 'live'`,
  ]);
  const byStatus = Object.fromEntries(statuses.map((r) => [r.status, r.n]));
  return {
    tests: tests[0]?.n ?? 0, total: statuses.reduce((sum, r) => sum + r.n, 0), byStatus,
    paid30: money.reduce((sum, r) => sum + r.recent_n, 0),
    revenue30: money.filter((r) => n(r.recent_minor) > 0).map((r) => ({ currency: r.currency, amountMinor: n(r.recent_minor) })),
    revenueAll: money.filter((r) => n(r.all_minor) > 0).map((r) => ({ currency: r.currency, amountMinor: n(r.all_minor) })),
    activeAccess: access[0]?.active ?? 0, revokedAccess: access[0]?.revoked ?? 0,
  };
}

/** Revokes an entitlement. The database checks the actor, the reason, the page's version and that it is not the actor's own. */
export async function revokeEntitlement(input: { actorId: string; entitlementId: string; reason: string; expected: Date }): Promise<string> {
  const rows = await db.$queryRaw<{ id: string }[]>`
    SELECT "prompy_admin_revoke_entitlement"(${input.actorId}, ${input.entitlementId}::uuid, ${input.reason}, ${input.expected}::timestamptz)::text AS "id"`;
  return rows[0].id;
}
