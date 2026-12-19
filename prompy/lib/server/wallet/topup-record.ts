import "server-only";
import type { Prisma } from "@/lib/generated/prisma/client";
import type { NormalizedPayment } from "@/lib/payments/types";
import { applyEntry } from "./ledger";

/**
 * Turns a verified top-up payment into wallet balance, exactly once. Called
 * only by the payment recorder and the webhook, inside their transaction, with
 * data from a verified webhook or the provider's own API.
 */

type Tx = Prisma.TransactionClient;

type LockedTopUp = {
  id: string;
  user_id: string | null;
  provider: string;
  amount_minor: number;
  currency: string;
  provider_payment_id: string | null;
  dispute_lost_at: Date | null;
};

async function lockTopUp(tx: Tx, id: string): Promise<LockedTopUp | null> {
  const rows = await tx.$queryRaw<LockedTopUp[]>`
    SELECT "id", "user_id", "provider", "amount_minor", "currency", "provider_payment_id", "dispute_lost_at"
      FROM "wallet_topup" WHERE "id" = ${id}::uuid FOR UPDATE`;
  return rows[0] ?? null;
}

async function audit(tx: Tx, action: string, topUpId: string, data: Prisma.InputJsonObject) {
  await tx.auditLog.create({ data: { actorId: null, action, targetType: "wallet_topup", targetId: topUpId, data } });
}

const takeBack = (tx: Tx, userId: string, topUp: LockedTopUp) =>
  applyEntry(tx, userId, {
    bucket: "spend",
    kind: "chargeback",
    amountMinor: -topUp.amount_minor,
    reference: topUp.id,
    idempotencyKey: `topup-chargeback:${topUp.id}`,
  });

export type TopUpOutcome =
  | { outcome: "credited" }
  /** Already recorded, or a failed attempt: the top-up stays open for another try. */
  | { outcome: "unchanged" }
  | { outcome: "refused"; code: "provider_mismatch" | "currency_mismatch" | "amount_mismatch" | "buyer_deleted" | "payment_conflict" };

/** Null when the payment's order is not a top-up at all. */
export async function recordTopUp(tx: Tx, providerId: string, payment: NormalizedPayment): Promise<TopUpOutcome | null> {
  const topUp = await lockTopUp(tx, payment.orderId);
  if (!topUp) return null;
  if (topUp.provider !== providerId) return { outcome: "refused", code: "provider_mismatch" };
  if (topUp.currency !== payment.currency) return { outcome: "refused", code: "currency_mismatch" };
  if (payment.outcome !== "captured") return { outcome: "unchanged" };

  const ids = { provider: providerId, paymentId: payment.providerPaymentId };
  if (topUp.provider_payment_id !== null) {
    if (topUp.provider_payment_id === payment.providerPaymentId) return { outcome: "unchanged" };
    // A second successful payment for one top-up: money was taken twice. Staff must look.
    await audit(tx, "topup.second_payment", topUp.id, { ...ids, amountMinor: payment.amountMinor });
    return { outcome: "refused", code: "payment_conflict" };
  }
  if (payment.amountMinor !== topUp.amount_minor) {
    await audit(tx, "topup.amount_mismatch", topUp.id, { ...ids, expectedMinor: topUp.amount_minor, receivedMinor: payment.amountMinor });
    return { outcome: "refused", code: "amount_mismatch" };
  }
  if (!topUp.user_id) return { outcome: "refused", code: "buyer_deleted" };

  await tx.walletTopUp.update({
    where: { id: topUp.id },
    data: { paidAt: new Date(), providerPaymentId: payment.providerPaymentId },
  });
  await applyEntry(tx, topUp.user_id, {
    bucket: "spend",
    kind: "topup",
    amountMinor: topUp.amount_minor,
    reference: topUp.id,
    idempotencyKey: `topup:${topUp.id}`,
  });
  await audit(tx, "topup.credited", topUp.id, ids);
  // The dispute reached us before the payment: record both, so the balance ends where it started.
  if (topUp.dispute_lost_at) await takeBack(tx, topUp.user_id, topUp);
  return { outcome: "credited" };
}

/** A lost dispute on a top-up. Returns false when the order is not a top-up of this provider. */
export async function reverseTopUp(
  tx: Tx,
  providerId: string,
  topUpId: string,
  disputeId: string,
  paymentId: string | null = null,
): Promise<boolean> {
  const topUp = await lockTopUp(tx, topUpId);
  if (!topUp || topUp.provider !== providerId) return false;
  if (topUp.dispute_lost_at) return true;
  if (paymentId && topUp.provider_payment_id && paymentId !== topUp.provider_payment_id) {
    // The dispute is about a payment that was never credited: the balance stays, staff are told.
    await audit(tx, "topup.dispute_other_payment", topUp.id, { provider: providerId, disputeId, paymentId });
    return true;
  }
  await tx.walletTopUp.update({ where: { id: topUp.id }, data: { disputeLostAt: new Date() } });
  await audit(tx, "topup.dispute_lost", topUp.id, { provider: providerId, disputeId });
  if (topUp.provider_payment_id !== null && topUp.user_id) await takeBack(tx, topUp.user_id, topUp);
  return true;
}
