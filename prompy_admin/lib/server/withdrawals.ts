import "server-only";

import { db } from "@/lib/db";

import type { Cursor } from "../review/queue";
import { WITHDRAWAL_PAGE_SIZE, type WithdrawalStatus } from "../withdrawals/rules";

/** Reads from the admin views only; writes through the audited database functions. */
export type WithdrawalRow = {
  withdrawalId: string; userId: string | null; name: string | null; handle: string | null; amountMinor: number; status: WithdrawalStatus;
  payoutMasked: string; requestedAt: Date; decidedAt: Date | null; rejectReason: string | null; paidAt: Date | null;
  transferReference: string | null; updatedAt: Date; banned: boolean; spendMinor: number; earningsMinor: number;
};

type Sql = Record<string, unknown>;
const toRow = (r: Sql): WithdrawalRow => ({
  withdrawalId: r.withdrawal_id as string, userId: (r.user_id as string | null) ?? null, name: (r.name as string | null) ?? null,
  handle: (r.handle as string | null) ?? null, amountMinor: r.amount_minor as number, status: r.status as WithdrawalStatus,
  payoutMasked: r.payout_masked as string, requestedAt: r.requested_at as Date, decidedAt: (r.decided_at as Date | null) ?? null,
  rejectReason: (r.reject_reason as string | null) ?? null, paidAt: (r.paid_at as Date | null) ?? null,
  transferReference: (r.transfer_reference as string | null) ?? null, updatedAt: r.updated_at as Date, banned: r.banned as boolean,
  spendMinor: r.spend_minor as number, earningsMinor: r.earnings_minor as number,
});

/** Oldest first, paged by the last row shown so that handled requests never shift the next page. */
export async function listWithdrawals(status: WithdrawalStatus, after: Cursor | null): Promise<{ rows: WithdrawalRow[]; next: Cursor | null }> {
  const rows = await db.$queryRaw<Sql[]>`
    SELECT * FROM "admin_withdrawal_overview"
     WHERE "status" = ${status}
       AND (${after?.at ?? null}::timestamptz IS NULL OR ("requested_at", "withdrawal_id") > (${after?.at ?? null}::timestamptz, ${after?.id ?? null}::uuid))
     ORDER BY "requested_at" ASC, "withdrawal_id" LIMIT ${WITHDRAWAL_PAGE_SIZE + 1}`;
  const page = rows.slice(0, WITHDRAWAL_PAGE_SIZE).map(toRow);
  const last = page.at(-1);
  return { rows: page, next: rows.length > WITHDRAWAL_PAGE_SIZE && last ? { at: last.requestedAt.toISOString(), id: last.withdrawalId } : null };
}

/** Sales of this creator that a reversed payment stands behind. */
export async function getDisputeFlags(userId: string): Promise<{ sales: number; earningsMinor: number; buyers: number } | null> {
  const rows = await db.$queryRaw<{ sales: number; earningsMinor: number; buyers: number }[]>`
    SELECT "sales", "earnings_minor" AS "earningsMinor", "buyers" FROM "admin_creator_dispute_flags" WHERE "user_id" = ${userId}`;
  return rows[0] ?? null;
}

export async function openWithdrawalCount(): Promise<number> {
  const rows = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS "n" FROM "admin_withdrawal_overview" WHERE "status" IN ('requested', 'approved')`;
  return rows[0]?.n ?? 0;
}

export async function getWithdrawal(id: string): Promise<WithdrawalRow | null> {
  const rows = await db.$queryRaw<Sql[]>`SELECT * FROM "admin_withdrawal_overview" WHERE "withdrawal_id" = ${id}::uuid`;
  return rows[0] ? toRow(rows[0]) : null;
}

type Act = { actorId: string; id: string; expected: Date };

export async function approveWithdrawal({ actorId, id, expected }: Act): Promise<void> {
  await db.$executeRaw`SELECT "prompy_admin_approve_withdrawal"(${actorId}, ${id}::uuid, ${expected}::timestamptz)`;
}
export async function rejectWithdrawal({ actorId, id, expected, reason }: Act & { reason: string }): Promise<void> {
  await db.$executeRaw`SELECT "prompy_admin_reject_withdrawal"(${actorId}, ${id}::uuid, ${reason}, ${expected}::timestamptz)`;
}
export async function payWithdrawal({ actorId, id, expected, reference }: Act & { reference: string }): Promise<void> {
  await db.$executeRaw`SELECT "prompy_admin_pay_withdrawal"(${actorId}, ${id}::uuid, ${reference}, ${expected}::timestamptz)`;
}

/** The sealed details. The database writes the audit entry on every call. */
export async function revealSealedPayout(actorId: string, id: string): Promise<{ ownerId: string; sealed: string }> {
  const rows = await db.$queryRaw<{ ownerId: string; sealed: string }[]>`
    SELECT "owner_id" AS "ownerId", "sealed" FROM "prompy_admin_reveal_payout"(${actorId}, ${id}::uuid)`;
  return rows[0]!;
}

export type WalletEntryRow = { entryId: string; bucket: string; kind: string; amountMinor: number; balanceAfterMinor: number; reference: string; createdAt: Date };

export async function getWallet(userId: string) {
  const [wallet, entries] = await Promise.all([
    db.$queryRaw<{ spendMinor: number; earningsMinor: number }[]>`
      SELECT "spend_minor" AS "spendMinor", "earnings_minor" AS "earningsMinor" FROM "admin_wallet_overview" WHERE "user_id" = ${userId}`,
    db.$queryRaw<WalletEntryRow[]>`
      SELECT "entry_id" AS "entryId", "bucket", "kind", "amount_minor" AS "amountMinor", "balance_after_minor" AS "balanceAfterMinor",
             "reference", "created_at" AS "createdAt"
        FROM "admin_wallet_entries" WHERE "user_id" = ${userId} ORDER BY "created_at" DESC, "entry_id" DESC LIMIT 50`,
  ]);
  return { spendMinor: wallet[0]?.spendMinor ?? 0, earningsMinor: wallet[0]?.earningsMinor ?? 0, entries };
}

export type TopUpRow = {
  topupId: string; userId: string | null; handle: string | null; amountMinor: number; currency: string; provider: string;
  providerOrderId: string | null; providerPaymentId: string | null; paidAt: Date | null; disputeLostAt: Date | null; createdAt: Date; flagCount: number;
};

export async function listTopUps(offset: number): Promise<{ rows: TopUpRow[]; more: boolean }> {
  const rows = await db.$queryRaw<TopUpRow[]>`
    SELECT "topup_id" AS "topupId", "user_id" AS "userId", "handle", "amount_minor" AS "amountMinor", "currency", "provider",
           "provider_order_id" AS "providerOrderId", "provider_payment_id" AS "providerPaymentId", "paid_at" AS "paidAt",
           "dispute_lost_at" AS "disputeLostAt", "created_at" AS "createdAt", "flag_count" AS "flagCount"
      FROM "admin_topup_log" ORDER BY "created_at" DESC, "topup_id" LIMIT ${WITHDRAWAL_PAGE_SIZE + 1} OFFSET ${offset}`;
  return { rows: rows.slice(0, WITHDRAWAL_PAGE_SIZE), more: rows.length > WITHDRAWAL_PAGE_SIZE };
}

export async function getEligibility(userId: string): Promise<{ stars: number; publishedFree: number }> {
  const rows = await db.$queryRaw<{ stars: number; publishedFree: number }[]>`
    SELECT "stars", "published_free" AS "publishedFree" FROM "admin_creator_eligibility" WHERE "user_id" = ${userId}`;
  return rows[0] ?? { stars: 0, publishedFree: 0 };
}
