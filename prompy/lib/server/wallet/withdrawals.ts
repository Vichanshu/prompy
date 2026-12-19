import "server-only";
import { db } from "@/lib/db";
import type { Prisma } from "@/lib/generated/prisma/client";
import { formatPrice } from "@/lib/config";
import { payoutPolicy, withdrawableMinor } from "@/lib/wallet/payout";
import { HttpError } from "../http-error";
import { PAYMENT_TX } from "../payments/transaction";
import { applyEntry, lockWallet } from "./ledger";

type Client = Prisma.TransactionClient | typeof db;

async function recentSales(client: Client, userId: string): Promise<number> {
  const since = new Date(Date.now() - payoutPolicy.earningsHoldDays * 86_400_000);
  const sum = await client.walletEntry.aggregate({
    where: { wallet: { userId }, kind: "sale", createdAt: { gt: since } },
    _sum: { amountMinor: true },
  });
  return sum._sum.amountMinor ?? 0;
}

/** What the wallet page shows: the amount available now and the latest requests. */
export async function getWithdrawalState(userId: string) {
  // One snapshot, so a sale landing meanwhile cannot be in one number and not the other.
  const [wallet, held, requests] = await db.$transaction(
    async (tx) =>
      [
        await tx.wallet.findUnique({ where: { userId }, select: { spendMinor: true, earningsMinor: true } }),
        await recentSales(tx, userId),
        await tx.withdrawal.findMany({
          where: { userId },
          orderBy: { requestedAt: "desc" },
          take: 10,
          select: { id: true, amountMinor: true, status: true, requestedAt: true, rejectReason: true },
        }),
      ] as const,
    { isolationLevel: "RepeatableRead" },
  );
  const balances = wallet ?? { spendMinor: 0, earningsMinor: 0 };
  return {
    availableMinor: withdrawableMinor({ ...balances, recentSalesMinor: held }),
    open: requests.some((request) => request.status === "requested" || request.status === "approved"),
    requests,
  };
}

/** Takes the amount out of earnings and records the request, together or not at all. */
export async function requestWithdrawal(userId: string, amountMinor: unknown) {
  if (typeof amountMinor !== "number" || !Number.isSafeInteger(amountMinor) || amountMinor < payoutPolicy.minWithdrawalMinor) {
    throw new HttpError(400, `The smallest withdrawal is ${formatPrice(payoutPolicy.minWithdrawalMinor)}.`);
  }
  return db.$transaction(async (tx) => {
    // Under the wallet lock the balance, the open request and the hold cannot move apart.
    const wallet = await lockWallet(tx, userId);
    const details = await tx.payoutDetail.findUnique({ where: { userId } });
    if (!details) throw new HttpError(409, "Save your payout details first.");
    const waitMs = payoutPolicy.changeWaitHours * 3_600_000;
    if (details.replacedAt && Date.now() - details.replacedAt.getTime() < waitMs) {
      throw new HttpError(409, `Withdrawals open ${payoutPolicy.changeWaitHours} hours after payout details change.`);
    }
    if (await tx.withdrawal.count({ where: { userId, status: { in: ["requested", "approved"] } } })) {
      throw new HttpError(409, "You already have a withdrawal being handled.");
    }
    const available = withdrawableMinor({ ...wallet, recentSalesMinor: await recentSales(tx, userId) });
    if (amountMinor > available) throw new HttpError(409, `You can withdraw up to ${formatPrice(available)} now.`);
    const request = await tx.withdrawal.create({
      data: { userId, amountMinor, payoutSealed: details.sealed, payoutMasked: details.masked },
      select: { id: true, amountMinor: true, status: true },
    });
    await applyEntry(tx, userId, {
      bucket: "earnings",
      kind: "withdrawal_hold",
      amountMinor: -amountMinor,
      reference: request.id,
      idempotencyKey: `withdrawal-hold:${request.id}`,
    });
    return request;
  }, PAYMENT_TX);
}
