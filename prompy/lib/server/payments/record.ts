import "server-only";
import type { Prisma } from "@/lib/generated/prisma/client";
import type { NormalizedPayment } from "@/lib/payments/types";
import { EntitlementError, grantEntitlementForPaidOrder, type GrantResult } from "../entitlements";
import { recordTopUp } from "../wallet/topup-record";

/**
 * The one place a payment becomes a purchase. The webhook and the buyer's
 * "confirm" check both call it, inside a database transaction, with a payment
 * that came from a verified webhook or from the provider's own API. Nothing
 * the browser says reaches it.
 *
 * Rules:
 * - The order row is locked first, so a webhook and a confirm for the same
 *   order run one after the other.
 * - Payments only move forward: a captured payment never becomes failed, and
 *   a repeat of the same payment changes nothing.
 * - An order becomes paid only for a captured payment whose amount and
 *   currency equal the order's; the database trigger checks it again.
 * - A closed order (cancelled or expired) is still paid by a late capture,
 *   because Prompy does not refund.
 * - An order whose dispute was already lost is recorded as paid but never
 *   gets access.
 */

type Tx = Prisma.TransactionClient;

export type RecordOutcome =
  /** The order is now paid and the buyer holds an entitlement. */
  | { outcome: "paid"; grant: GrantResult["outcome"] | "blocked_dispute" }
  /** A wallet top-up was added to the balance. */
  | { outcome: "topped_up" }
  /** Nothing new: the payment or the paid order was already recorded. */
  | { outcome: "unchanged" }
  /** A failed attempt was recorded; the order stays open so the buyer can retry. */
  | { outcome: "failed_recorded" }
  /** Not recorded: pending attempts have no effect until they are captured. */
  | { outcome: "ignored" }
  /** Needs staff: the provider reported something our order cannot accept. */
  | { outcome: "refused"; code: RefusalCode };

export type RefusalCode =
  | "unknown_order"
  | "provider_mismatch"
  | "currency_mismatch"
  | "amount_mismatch"
  | "buyer_deleted"
  | "payment_conflict"
  | "order_not_payable"
  | "second_payment";

type LockedOrder = {
  id: string;
  provider: string;
  status: string;
  amount_minor: number;
  currency: string;
  buyer_id: string | null;
  prompt_id: string;
  dispute_lost_at: Date | null;
};

async function lockOrder(tx: Tx, orderId: string): Promise<LockedOrder | null> {
  const rows = await tx.$queryRaw<LockedOrder[]>`
    SELECT "id", "provider", "status"::text AS "status", "amount_minor", "currency", "buyer_id", "prompt_id", "dispute_lost_at"
      FROM "purchase_order" WHERE "id" = ${orderId}::uuid FOR UPDATE`;
  return rows[0] ?? null;
}

const refused = (code: RefusalCode): RecordOutcome => ({ outcome: "refused", code });

async function audit(tx: Tx, action: string, orderId: string, data: Prisma.InputJsonObject) {
  await tx.auditLog.create({ data: { actorId: null, action, targetType: "purchase_order", targetId: orderId, data } });
}

export async function recordPayment(tx: Tx, providerId: string, payment: NormalizedPayment): Promise<RecordOutcome> {
  if (payment.outcome === "pending") return { outcome: "ignored" };

  const order = await lockOrder(tx, payment.orderId);
  if (!order) {
    const topUp = await recordTopUp(tx, providerId, payment);
    if (!topUp) return refused("unknown_order");
    if (topUp.outcome === "refused") return refused(topUp.code);
    return topUp.outcome === "credited" ? { outcome: "topped_up" } : { outcome: "unchanged" };
  }
  if (order.provider !== providerId) return refused("provider_mismatch");
  if (order.currency !== payment.currency) return refused("currency_mismatch");

  const existing = await tx.payment.findUnique({
    where: { provider_providerPaymentId: { provider: providerId, providerPaymentId: payment.providerPaymentId } },
    select: { id: true, orderId: true, status: true, amountMinor: true },
  });
  // A provider payment id that belongs to a different order, or a payment that changed amount, is never merged.
  if (existing && (existing.orderId !== order.id || existing.amountMinor !== payment.amountMinor)) {
    return refused("payment_conflict");
  }

  if (payment.outcome === "failed") {
    // Failed after captured (or a repeat) changes nothing: payments only move forward.
    if (existing) return { outcome: "unchanged" };
    await tx.payment.create({
      data: {
        orderId: order.id,
        provider: providerId,
        providerPaymentId: payment.providerPaymentId,
        status: "failed",
        amountMinor: payment.amountMinor,
        currency: payment.currency,
        method: payment.method,
        errorCode: payment.errorCode,
      },
    });
    if (order.status === "created") {
      await tx.purchaseOrder.update({ where: { id: order.id }, data: { status: "attempted" } });
    }
    return { outcome: "failed_recorded" };
  }

  // Captured. The amount must be exactly what the order costs.
  if (payment.amountMinor !== order.amount_minor) {
    await audit(tx, "payment.amount_mismatch", order.id, {
      provider: providerId,
      paymentId: payment.providerPaymentId,
      expectedMinor: order.amount_minor,
      receivedMinor: payment.amountMinor,
    });
    return refused("amount_mismatch");
  }

  if (!existing) {
    await tx.payment.create({
      data: {
        orderId: order.id,
        provider: providerId,
        providerPaymentId: payment.providerPaymentId,
        status: "captured",
        amountMinor: payment.amountMinor,
        currency: payment.currency,
        method: payment.method,
        capturedAt: new Date(),
      },
    });
  } else if (existing.status === "authorized") {
    await tx.payment.update({ where: { id: existing.id }, data: { status: "captured", capturedAt: new Date() } });
  } else if (existing.status === "failed") {
    // A payment the provider called failed cannot now be captured: do not trust it.
    return refused("payment_conflict");
  }

  if (order.status === "paid") {
    if (existing) return { outcome: "unchanged" };
    // A different payment on an order that was already paid: money was taken twice. It is kept on record for staff.
    await audit(tx, "payment.second_capture", order.id, { provider: providerId, paymentId: payment.providerPaymentId });
    return refused("second_payment");
  }
  if (!["created", "attempted", "cancelled", "expired"].includes(order.status)) return refused("order_not_payable");

  await tx.purchaseOrder.update({ where: { id: order.id }, data: { status: "paid", paidAt: new Date() } });
  if (order.dispute_lost_at) {
    // The dispute for this order was already lost (it reached us before the payment did): no access, staff are told.
    await audit(tx, "payment.captured_after_dispute", order.id, { provider: providerId, paymentId: payment.providerPaymentId });
    return { outcome: "paid", grant: "blocked_dispute" };
  }
  try {
    const grant = await grantEntitlementForPaidOrder(tx, { orderId: order.id });
    await audit(tx, "payment.captured", order.id, { provider: providerId, paymentId: payment.providerPaymentId });
    if (grant.outcome === "duplicate") {
      // The buyer already held this prompt through another order: money was taken twice. Staff must look.
      await audit(tx, "payment.duplicate_purchase", order.id, { provider: providerId, paymentId: payment.providerPaymentId });
    }
    return { outcome: "paid", grant: grant.outcome };
  } catch (error) {
    if (error instanceof EntitlementError && error.code === "buyer_deleted") return refused("buyer_deleted");
    throw error;
  }
}
