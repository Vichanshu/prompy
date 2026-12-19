import "server-only";

import { db } from "@/lib/db";

import { WEBHOOK_PAGE_SIZE, type WebhookStatus } from "../orders/webhooks";
import type { Cursor } from "../review/queue";

/** Reads the admin views only: a summary of each notification, never its payload. */
export type WebhookRow = {
  eventRowId: string; provider: string; eventType: string; status: WebhookStatus; error: string | null;
  receivedAt: Date; orderId: string | null;
};

/** Newest first, paged by the last row shown so that new events never shift the next page. */
export async function listWebhooks(status: WebhookStatus | null, before: Cursor | null): Promise<{ rows: WebhookRow[]; next: Cursor | null }> {
  const found = await db.$queryRaw<Omit<WebhookRow, "orderId">[]>`
    SELECT "event_row_id" AS "eventRowId", "provider", "event_type" AS "eventType", "status"::text AS "status", "error", "received_at" AS "receivedAt"
      FROM "admin_webhook_log"
     WHERE (${status}::text IS NULL OR "status"::text = ${status})
       AND (${before?.at ?? null}::timestamptz IS NULL OR ("received_at", "event_row_id") < (${before?.at ?? null}::timestamptz, ${before?.id ?? null}::uuid))
     ORDER BY "received_at" DESC, "event_row_id" DESC LIMIT ${WEBHOOK_PAGE_SIZE + 1}`;
  const page = found.slice(0, WEBHOOK_PAGE_SIZE);
  // Which purchase order each one mentions, if any (a wallet top-up has none).
  const ids = page.map((row) => row.eventRowId);
  const orders = ids.length
    ? await db.$queryRaw<{ eventRowId: string; orderId: string }[]>`
        SELECT "event_row_id" AS "eventRowId", "order_id" AS "orderId" FROM "admin_order_webhooks" WHERE "event_row_id" = ANY(${ids}::uuid[])`
    : [];
  const orderOf = new Map(orders.map((row) => [row.eventRowId, row.orderId]));
  const last = page.at(-1);
  return {
    rows: page.map((row) => ({ ...row, orderId: orderOf.get(row.eventRowId) ?? null })),
    next: found.length > WEBHOOK_PAGE_SIZE && last ? { at: last.receivedAt.toISOString(), id: last.eventRowId } : null,
  };
}

export async function webhookCounts(): Promise<Partial<Record<WebhookStatus, number>>> {
  const rows = await db.$queryRaw<{ status: WebhookStatus; n: number }[]>`
    SELECT "status"::text AS "status", count(*)::int AS "n" FROM "admin_webhook_log" GROUP BY 1`;
  return Object.fromEntries(rows.map((row) => [row.status, row.n]));
}
