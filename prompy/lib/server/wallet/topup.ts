import "server-only";
import { db } from "@/lib/db";
import { paymentPolicy } from "@/lib/payments/policy";
import { getActivePayments, getProviderByName } from "@/lib/payments/registry";
import { ProviderError, type CheckoutSession } from "@/lib/payments/types";
import { isTopUpAmount, topUpPolicy, type TopUpView } from "@/lib/wallet/topup";
import { serverEnv } from "../env";
import { HttpError } from "../http-error";
import { logServerError } from "../log";
import { recordPayment } from "../payments/record";
import { PAYMENT_TX } from "../payments/transaction";
import { addToWindow } from "../rate-limit";
import { lockWallet } from "./ledger";

/**
 * Starting and checking a wallet top-up. The browser sends only an amount;
 * balance is added only from a verified payment (see topup-record.ts).
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type TopUpStart = { topUpId: string; amountMinor: number; checkout: CheckoutSession };

export async function startTopUp(userId: string, amountMinor: unknown): Promise<TopUpStart> {
  const payments = getActivePayments();
  const origin = serverEnv.authUrl;
  if (!payments || !origin) throw new HttpError(503, "Top-ups are not open yet.");
  if (!isTopUpAmount(amountMinor)) {
    throw new HttpError(400, `Enter an amount between ₹${topUpPolicy.minMinor / 100} and ₹${topUpPolicy.maxMinor / 100}.`);
  }
  if (
    (await addToWindow(`topup:m:${userId}`, 60)) > topUpPolicy.limits.perMinute ||
    (await addToWindow(`topup:d:${userId}`, 86_400)) > topUpPolicy.limits.perDay
  ) {
    throw new HttpError(429, "Too many top-up attempts. Try again later.");
  }

  const topUp = await createWithinLimit(userId, amountMinor, payments.provider.id);
  try {
    const order = await payments.provider.createOrder({
      orderId: topUp.id,
      amountMinor,
      currency: topUpPolicy.currency,
      buyerId: userId,
      returnUrl: `${origin}/wallet/topup/${topUp.id}`,
      notifyUrl: origin.startsWith("https://") ? `${origin}/api/webhooks/${payments.provider.id}` : null,
      expiresAt: new Date(topUp.createdAt.getTime() + paymentPolicy.orderTtlMinutes * 60_000),
    });
    await db.walletTopUp.update({ where: { id: topUp.id }, data: { providerOrderId: order.providerOrderId } });
    return { topUpId: topUp.id, amountMinor, checkout: order.checkout };
  } catch (error) {
    logServerError("topup provider error", error);
    if (error instanceof ProviderError && !error.retryable) {
      throw new HttpError(502, "The top-up could not be started. Please contact support.");
    }
    throw new HttpError(502, "Payments are unavailable right now. Try again in a moment.");
  }
}

const MAX_INTEGER_MINOR = 2_147_483_647;
const configuredLimit = process.env.WALLET_MAX_BALANCE_MINOR?.trim();
const maxBalanceMinor = configuredLimit && /^\d+$/.test(configuredLimit) &&
  Number(configuredLimit) > 0 && Number(configuredLimit) <= MAX_INTEGER_MINOR
  ? Number(configuredLimit) : topUpPolicy.maxBalanceMinor;

/** Reserve space before sending the buyer to the gateway, under the same lock as credits. */
async function createWithinLimit(userId: string, amountMinor: number, provider: string) {
  return db.$transaction(async (tx) => {
    const wallet = await lockWallet(tx, userId);
    const cutoff = new Date(Date.now() - paymentPolicy.orderTtlMinutes * 60_000);
    const [reserved] = await tx.$queryRaw<{ open_minor: bigint; unreconciled_minor: bigint }[]>`
      SELECT coalesce(sum("amount_minor") FILTER (WHERE "created_at" > ${cutoff}), 0) AS "open_minor",
             coalesce(sum("amount_minor"), 0) AS "unreconciled_minor"
        FROM "wallet_topup" WHERE "user_id" = ${userId} AND "paid_at" IS NULL`;
    const projected = BigInt(Math.max(0, wallet.spendMinor) + amountMinor);
    // Local expiry stops checkout but doesn't prove the provider never took the money.
    // Reserve storage for every unrecorded capture, even after the session expires.
    if (projected + reserved.unreconciled_minor > BigInt(MAX_INTEGER_MINOR)) {
      throw new HttpError(409, "This wallet cannot accept another top-up while earlier payments may still be confirmed.");
    }
    if (projected + reserved.open_minor > BigInt(maxBalanceMinor)) {
      throw new HttpError(
        409,
        `A wallet can hold up to ₹${maxBalanceMinor / 100} of added money, including payments still open.`,
      );
    }
    return tx.walletTopUp.create({
      data: { userId, amountMinor, currency: topUpPolicy.currency, provider },
      select: { id: true, createdAt: true },
    });
  }, PAYMENT_TX);
}

/** The user's own top-up, or 404 (also for someone else's). */
async function ownTopUp(userId: string, topUpId: unknown) {
  if (typeof topUpId !== "string" || !UUID.test(topUpId)) throw new HttpError(404, "Top-up not found.");
  const topUp = await db.walletTopUp.findFirst({
    where: { id: topUpId, userId },
    select: { id: true, amountMinor: true, provider: true, paidAt: true, disputeLostAt: true },
  });
  if (!topUp) throw new HttpError(404, "Top-up not found.");
  return topUp;
}

const view = (topUp: Awaited<ReturnType<typeof ownTopUp>>): TopUpView => ({
  topUpId: topUp.id,
  amountMinor: topUp.amountMinor,
  credited: topUp.paidAt !== null,
  reversed: topUp.disputeLostAt !== null,
});

export async function getTopUp(userId: string, topUpId: unknown): Promise<TopUpView> {
  return view(await ownTopUp(userId, topUpId));
}

/** Asks the provider what was paid and records it through the same path as the webhook. */
export async function confirmTopUp(userId: string, topUpId: unknown): Promise<TopUpView> {
  const topUp = await ownTopUp(userId, topUpId);
  if (topUp.paidAt) return view(topUp);
  if ((await addToWindow(`topup:confirm:${userId}`, 60)) > paymentPolicy.limits.confirmPerMinute) {
    throw new HttpError(429, "Too many checks. Wait a moment.");
  }
  const provider = getProviderByName(topUp.provider);
  if (!provider) throw new HttpError(503, "Payments are not available right now.");
  try {
    for (const payment of await provider.listOrderPayments(topUp.id)) {
      if (payment.outcome !== "captured") continue;
      const recorded = await db.$transaction((tx) => recordPayment(tx, provider.id, payment), PAYMENT_TX);
      if (recorded.outcome === "refused") logServerError("topup confirm refused", new Error(`payment_${recorded.code}`));
    }
  } catch (error) {
    logServerError("topup confirm error", error);
    throw new HttpError(502, "We could not check the payment just now. It will be confirmed automatically.");
  }
  return getTopUp(userId, topUp.id);
}
