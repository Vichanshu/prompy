import "server-only";
import type { Prisma } from "@/lib/generated/prisma/client";
import { db } from "@/lib/db";
import type { PaymentProvider } from "@/lib/payments/provider";
import type { NormalizedEvent, VerifiedWebhook } from "@/lib/payments/types";
import { EntitlementError, revokeEntitlementForOrder } from "../entitlements";
import { reverseTopUp } from "../wallet/topup-record";
import { recordPayment } from "./record";
import { PAYMENT_TX } from "./transaction";

/**
 * Processes one provider webhook that has already passed signature
 * verification. Every delivery is stored first, then handled once:
 *
 * - Deduplication: (provider, event id) is unique. A repeat of an event that
 *   was processed or ignored does nothing. A repeat of one that failed (or was
 *   interrupted) is tried again, so a provider's retry can repair it.
 * - The event row and its effects commit together, so a half-handled event
 *   can never be marked processed.
 * - Business keys (one payment id, one entitlement per order) protect against
 *   a second layer of duplicates.
 */

export type WebhookResult =
  | { result: "processed" }
  | { result: "duplicate" }
  | { result: "ignored" }
  /** Understood but refused for a reason a retry cannot fix; recorded for staff. */
  | { result: "refused"; code: string };

type ClaimedEvent = { id: string; status: string };

/** Stores the event (once) and locks its row for the rest of the transaction. */
async function claimEvent(tx: Prisma.TransactionClient, provider: string, verified: VerifiedWebhook): Promise<ClaimedEvent> {
  await tx.paymentWebhookEvent.createMany({
    data: [
      {
        provider,
        eventId: verified.eventId,
        eventType: verified.eventType,
        payload: verified.summary,
      },
    ],
    skipDuplicates: true,
  });
  const rows = await tx.$queryRaw<ClaimedEvent[]>`
    SELECT "id", "status"::text AS "status" FROM "payment_webhook_event"
     WHERE "provider" = ${provider} AND "event_id" = ${verified.eventId} FOR UPDATE`;
  const row = rows[0];
  if (!row) throw new Error("webhook event row missing");
  return row;
}

type Handled = { status: "processed" | "ignored" | "failed"; error: string | null; result: WebhookResult };

async function dispatch(tx: Prisma.TransactionClient, provider: string, event: NormalizedEvent): Promise<Handled> {
  switch (event.kind) {
    case "payment": {
      const recorded = await recordPayment(tx, provider, event.payment);
      if (recorded.outcome === "refused") {
        return { status: "failed", error: recorded.code, result: { result: "refused", code: recorded.code } };
      }
      if (recorded.outcome === "ignored") return { status: "ignored", error: null, result: { result: "ignored" } };
      return { status: "processed", error: null, result: { result: "processed" } };
    }
    case "dispute_lost": {
      const order = await tx.purchaseOrder.findUnique({ where: { id: event.orderId }, select: { provider: true } });
      if (!order && (await reverseTopUp(tx, provider, event.orderId, event.disputeId, event.providerPaymentId))) {
        return { status: "processed", error: null, result: { result: "processed" } };
      }
      if (!order || order.provider !== provider) {
        return { status: "failed", error: "unknown_order", result: { result: "refused", code: "unknown_order" } };
      }
      // Keep the decision even when there is nothing to revoke yet: a capture recorded later must not grant access.
      await tx.purchaseOrder.updateMany({ where: { id: event.orderId, disputeLostAt: null }, data: { disputeLostAt: new Date() } });
      try {
        await revokeEntitlementForOrder(tx, {
          orderId: event.orderId,
          reason: "chargeback",
          note: `dispute ${event.disputeId}`,
        });
      } catch (error) {
        // No access exists yet (the payment is not recorded): the decision above is enough.
        if (error instanceof EntitlementError && error.code === "no_entitlement") {
          return { status: "processed", error: null, result: { result: "processed" } };
        }
        if (error instanceof EntitlementError) {
          return { status: "failed", error: error.code, result: { result: "refused", code: error.code } };
        }
        throw error;
      }
      return { status: "processed", error: null, result: { result: "processed" } };
    }
    case "ignored":
      return {
        status: "ignored",
        // "flag:" marks events staff should look at (see admin_webhook_log).
        error: `${event.flag ? "flag:" : ""}${event.reason}`.slice(0, 200),
        result: { result: "ignored" },
      };
  }
}

export async function processWebhook(provider: PaymentProvider, verified: VerifiedWebhook): Promise<WebhookResult> {
  try {
    return await db.$transaction(async (tx) => {
      const claimed = await claimEvent(tx, provider.id, verified);
      if (claimed.status === "processed" || claimed.status === "ignored") return { result: "duplicate" } as WebhookResult;

      const handled = await dispatch(tx, provider.id, verified.event);
      await tx.paymentWebhookEvent.update({
        where: { id: claimed.id },
        data: { status: handled.status, error: handled.error, processedAt: new Date() },
      });
      return handled.result;
    }, PAYMENT_TX);
  } catch (error) {
    await markFailed(provider.id, verified).catch(() => undefined);
    throw error;
  }
}

/** After a rollback: keeps a record that this event failed, so staff and retries can see it. */
async function markFailed(provider: string, verified: VerifiedWebhook) {
  await db.paymentWebhookEvent.createMany({
    data: [
      {
        provider,
        eventId: verified.eventId,
        eventType: verified.eventType,
        payload: verified.summary,
        status: "failed",
        error: "processing_error",
      },
    ],
    skipDuplicates: true,
  });
  // Never overwrite an event that finished in the meantime.
  await db.paymentWebhookEvent.updateMany({
    where: { provider, eventId: verified.eventId, status: { in: ["received", "failed"] } },
    data: { status: "failed", error: "processing_error" },
  });
}
