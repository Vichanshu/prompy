import "server-only";
import { db } from "@/lib/db";
import { paymentPolicy } from "@/lib/payments/policy";
import type { PaymentProvider } from "@/lib/payments/provider";
import { getActivePayments, getProviderByName, storedEnvironment } from "@/lib/payments/registry";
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

  let topUp = await createWithinLimit(userId, amountMinor, payments.provider);
  if (!topUp) {
    await settleOldTopUps(userId);
    topUp = await createWithinLimit(userId, amountMinor, payments.provider);
  }
  if (!topUp) {
    throw new HttpError(
      409,
      `A wallet can hold up to ₹${topUpPolicy.maxBalanceMinor / 100} of added money, including payments still open.`,
    );
  }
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
    // The buyer never received a payment session, so this attempt cannot be paid: release it.
    await db.walletTopUp
      .deleteMany({ where: { id: topUp.id, paidAt: null } })
      .catch((failure) => logServerError("topup release error", failure));
    if (error instanceof ProviderError && !error.retryable) {
      throw new HttpError(502, "The top-up could not be started. Please contact support.");
    }
    throw new HttpError(502, "Payments are unavailable right now. Try again in a moment.");
  }
}

/**
 * Records the top-up only if the wallet can hold it, counting every other
 * top-up that may still be paid. Checked before any money is taken: a payment
 * the provider accepted is always credited. The wallet lock keeps the sum
 * steady. Null when it does not fit.
 */
async function createWithinLimit(userId: string, amountMinor: number, provider: PaymentProvider) {
  return db.$transaction(async (tx) => {
    const wallet = await lockWallet(tx, userId);
    const payable = await tx.walletTopUp.aggregate({
      where: { userId, paidAt: null, disputeLostAt: null },
      _sum: { amountMinor: true },
    });
    if (Math.max(0, wallet.spendMinor) + (payable._sum.amountMinor ?? 0) + amountMinor > topUpPolicy.maxBalanceMinor) return null;
    return tx.walletTopUp.create({
      data: { userId, amountMinor, currency: topUpPolicy.currency, provider: provider.id, environment: storedEnvironment(provider) },
      select: { id: true, createdAt: true },
    });
  }, PAYMENT_TX);
}

/**
 * Old unpaid top-ups stop counting only once the provider settles them: a paid
 * one is credited, one that can no longer be paid is removed. When the
 * provider cannot say, it stays.
 */
async function settleOldTopUps(userId: string) {
  const old = await db.walletTopUp.findMany({
    where: {
      userId,
      paidAt: null,
      disputeLostAt: null,
      createdAt: { lt: new Date(Date.now() - paymentPolicy.orderTtlMinutes * 60_000) },
    },
    orderBy: { createdAt: "asc" },
    take: 10,
    select: { id: true, provider: true },
  });
  for (const topUp of old) {
    const provider = getProviderByName(topUp.provider);
    if (!provider) continue;
    try {
      if ((await provider.closeOrder(topUp.id)) === "closed") {
        await db.walletTopUp.deleteMany({ where: { id: topUp.id, paidAt: null } });
        continue;
      }
      for (const payment of await provider.listOrderPayments(topUp.id)) {
        if (payment.outcome === "captured") await db.$transaction((tx) => recordPayment(tx, provider.id, payment), PAYMENT_TX);
      }
    } catch (error) {
      logServerError("topup settle error", error);
    }
  }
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
