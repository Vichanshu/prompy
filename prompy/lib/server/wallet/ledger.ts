import "server-only";
import { db } from "@/lib/db";
import type { Prisma } from "@/lib/generated/prisma/client";
import { isValidEntry, leavesEnough, type EntryInput } from "@/lib/wallet/rules";

/**
 * The only code that writes the wallet tables. Callers run `applyEntry` inside
 * their own transaction, so a purchase or a top-up and its money movement
 * commit or roll back together. The database moves the balance from the entry.
 */

type Tx = Prisma.TransactionClient;

export type WalletErrorCode = "invalid_entry" | "insufficient_funds" | "key_conflict";

export class WalletError extends Error {
  readonly code: WalletErrorCode;

  constructor(code: WalletErrorCode) {
    super(`wallet: ${code}`);
    this.name = "WalletError";
    this.code = code;
  }
}

export type Balances = { spendMinor: number; earningsMinor: number };
export type ApplyResult = { outcome: "applied" | "duplicate"; balanceAfterMinor: number };

/** Creates the wallet if needed and locks it, so movements on one wallet run one at a time. */
export async function lockWallet(tx: Tx, userId: string): Promise<{ id: string } & Balances> {
  await tx.wallet.createMany({ data: [{ userId }], skipDuplicates: true });
  const rows = await tx.$queryRaw<Array<{ id: string; spend_minor: number; earnings_minor: number }>>`
    SELECT "id", "spend_minor", "earnings_minor" FROM "wallet" WHERE "user_id" = ${userId} FOR UPDATE`;
  const row = rows[0];
  if (!row) throw new Error("wallet row missing");
  return { id: row.id, spendMinor: row.spend_minor, earningsMinor: row.earnings_minor };
}

/**
 * Locks several wallets at once, always in the same order, before any of them is
 * moved: two purchases between the same two people then wait instead of deadlocking.
 */
export async function lockWallets(tx: Tx, userIds: string[]): Promise<Map<string, Balances>> {
  const locked = new Map<string, Balances>();
  for (const userId of [...new Set(userIds)].sort()) locked.set(userId, await lockWallet(tx, userId));
  return locked;
}

export async function applyEntry(tx: Tx, userId: string, input: EntryInput): Promise<ApplyResult> {
  if (!isValidEntry(input)) throw new WalletError("invalid_entry");
  const wallet = await lockWallet(tx, userId);

  const existing = await tx.walletEntry.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
  if (existing) {
    const same =
      existing.walletId === wallet.id &&
      existing.bucket === input.bucket &&
      existing.kind === input.kind &&
      existing.amountMinor === input.amountMinor &&
      existing.reference === input.reference;
    if (!same) throw new WalletError("key_conflict");
    return { outcome: "duplicate", balanceAfterMinor: existing.balanceAfterMinor };
  }

  const balance = input.bucket === "spend" ? wallet.spendMinor : wallet.earningsMinor;
  if (!leavesEnough(balance, input)) throw new WalletError("insufficient_funds");

  const entry = await tx.walletEntry.create({ data: { walletId: wallet.id, ...input }, select: { balanceAfterMinor: true } });
  return { outcome: "applied", balanceAfterMinor: entry.balanceAfterMinor };
}

export async function getBalances(userId: string): Promise<Balances> {
  const wallet = await db.wallet.findUnique({ where: { userId }, select: { spendMinor: true, earningsMinor: true } });
  return wallet ?? { spendMinor: 0, earningsMinor: 0 };
}
