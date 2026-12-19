import "server-only";
import { db } from "@/lib/db";
import { checkPayoutDetails, maskPayout, payoutPolicy } from "@/lib/wallet/payout";
import { HttpError } from "../http-error";
import { PAYMENT_TX } from "../payments/transaction";
import { addToWindow, readWindow } from "../rate-limit";
import { lockWallet } from "./ledger";
import { payoutKey, seal } from "./payout-crypto";

const DAY_SECONDS = 86_400;

/** What the owner may see again: the masked summary, never the full values. */
export async function getPayoutSummary(userId: string) {
  return db.payoutDetail.findUnique({ where: { userId }, select: { masked: true, changedAt: true } });
}

export async function savePayoutDetails(userId: string, signedInAt: Date, input: unknown) {
  const key = payoutKey();
  if (!key) throw new HttpError(503, "Payout details can't be saved yet.");
  // A borrowed old session must not be able to redirect someone's money.
  if (Date.now() - signedInAt.getTime() > payoutPolicy.freshSignInMinutes * 60_000) {
    throw new HttpError(403, "For your security, sign out and sign in again, then save your payout details.");
  }
  const checked = checkPayoutDetails(input);
  if (!checked.ok) throw new HttpError(400, checked.message);
  const { details } = checked;
  const data = { method: details.method, sealed: seal(JSON.stringify(details), userId, key), masked: maskPayout(details) };

  return db.$transaction(async (tx) => {
    // The wallet lock serialises saves, so the daily count holds.
    const wallet = await lockWallet(tx, userId);
    // Nothing to collect until there is something to pay; saved details can still be changed.
    if (wallet.earningsMinor <= 0 && !(await tx.payoutDetail.count({ where: { userId } }))) {
      throw new HttpError(409, "Payout details are asked for once you have earnings.");
    }
    const window = `payout:${userId}`;
    if ((await readWindow(window, DAY_SECONDS, tx)) >= payoutPolicy.savesPerDay) {
      throw new HttpError(429, "You changed your payout details too often. Try again tomorrow.");
    }
    await addToWindow(window, DAY_SECONDS, 1, tx);
    return tx.payoutDetail.upsert({
      where: { userId },
      create: { userId, ...data },
      update: { ...data, changedAt: new Date(), replacedAt: new Date() },
      select: { masked: true, changedAt: true },
    });
  }, PAYMENT_TX);
}
