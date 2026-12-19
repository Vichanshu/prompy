import "server-only";
import { db } from "@/lib/db";
import { paymentPolicy } from "@/lib/payments/policy";
import type { PaymentProvider } from "@/lib/payments/provider";
import { getProviderByName } from "@/lib/payments/registry";
import { logServerError } from "../log";
import { recordPayment } from "../payments/record";
import { PAYMENT_TX } from "../payments/transaction";
import { addToWindow } from "../rate-limit";

/**
 * Catches payments whose webhook never arrived: asks the provider about unpaid
 * top-ups. A paid one is credited through the same path as the webhook; one past
 * its payment time that can no longer be paid is removed. When the provider
 * cannot say, the top-up stays for the next check.
 */

export type OpenTopUp = { id: string; provider: string; createdAt: Date };
export type SettleTotals = { checked: number; credited: number; closed: number; failed: number; budgetReached: boolean };
type Options = { deadline?: number; findProvider?: typeof getProviderByName };

const open = { paidAt: null, disputeLostAt: null } as const;
const select = { id: true, provider: true, createdAt: true } as const;
const ttlMs = () => paymentPolicy.orderTtlMinutes * 60_000;

/** One top-up: ask the provider, then credit or remove it. */
async function settleOne(topUp: OpenTopUp, provider: PaymentProvider): Promise<"credited" | "closed" | "refused" | null> {
  // Only an order whose payment time is over is closed; a newer one may still be being paid.
  if (Date.now() - topUp.createdAt.getTime() > ttlMs() && (await provider.closeOrder(topUp.id)) === "closed") {
    const removed = await db.walletTopUp.deleteMany({ where: { id: topUp.id, paidAt: null } });
    return removed.count ? "closed" : null;
  }
  let result: "credited" | "refused" | null = null;
  for (const payment of await provider.listOrderPayments(topUp.id)) {
    if (payment.outcome !== "captured") continue;
    const recorded = await db.$transaction((tx) => recordPayment(tx, provider.id, payment), PAYMENT_TX);
    if (recorded.outcome === "topped_up") result = "credited";
    if (recorded.outcome === "refused") {
      logServerError("topup settle refused", new Error(`payment_${recorded.code}`));
      result ??= "refused";
    }
  }
  return result;
}

const LATE = Symbol("late");

/**
 * Stops waiting at the deadline, so the caller can still answer. The work left
 * behind is safe to abandon: each credit is one transaction and can be repeated.
 */
async function before<T>(deadline: number | undefined, work: Promise<T>): Promise<T | typeof LATE> {
  if (!deadline) return work;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<typeof LATE>((resolve) => {
    timer = setTimeout(() => resolve(LATE), Math.max(0, deadline - Date.now()));
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

export async function settleTopUps(topUps: OpenTopUp[], { deadline, findProvider = getProviderByName }: Options = {}) {
  const totals: SettleTotals = { checked: 0, credited: 0, closed: 0, failed: 0, budgetReached: false };
  for (const topUp of topUps) {
    if (deadline && Date.now() >= deadline) {
      totals.budgetReached = true;
      break;
    }
    const provider = findProvider(topUp.provider);
    if (!provider) continue;
    totals.checked++;
    try {
      // Noted before asking, so one that hangs or fails still goes to the back of the queue.
      await db.walletTopUp.updateMany({ where: { id: topUp.id }, data: { lastCheckedAt: new Date() } });
      const result = await before(deadline, settleOne(topUp, provider));
      if (result === LATE) {
        totals.failed++;
        totals.budgetReached = true;
        break;
      }
      if (result === "credited") totals.credited++;
      if (result === "closed") totals.closed++;
      if (result === "refused") totals.failed++;
    } catch (error) {
      totals.failed++;
      logServerError("topup settle error", error);
    }
  }
  return totals;
}

/** The user's top-ups past their payment time, before a new one is refused for lack of room. */
export async function settleExpiredTopUps(userId: string) {
  const old = await db.walletTopUp.findMany({
    where: { userId, ...open, createdAt: { lt: new Date(Date.now() - ttlMs()) } },
    orderBy: { createdAt: "asc" },
    take: 10,
    select,
  });
  await settleTopUps(old);
}

/** When the wallet page opens. Never throws: the page shows either way. */
export async function settleOwnTopUps(userId: string, options?: Options) {
  try {
    const waiting = await db.walletTopUp.findMany({
      where: { userId, ...open, createdAt: { lt: new Date(Date.now() - 60_000) } },
      orderBy: { createdAt: "desc" },
      take: 5,
      select,
    });
    if (waiting.length === 0 || (await addToWindow(`topup:settle:${userId}`, 60)) > 2) return;
    await settleTopUps(waiting, { deadline: Date.now() + 5000, ...options });
  } catch (error) {
    logServerError("topup settle error", error);
  }
}

/** The daily job: everyone's waiting top-ups, those not asked about for longest first. */
export async function settleAllTopUps(deadline: number, options?: Options) {
  const waiting = await db.walletTopUp.findMany({
    where: { ...open, createdAt: { lt: new Date(Date.now() - 5 * 60_000) } },
    orderBy: [{ lastCheckedAt: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }],
    take: 200,
    select,
  });
  return settleTopUps(waiting, { ...options, deadline });
}
