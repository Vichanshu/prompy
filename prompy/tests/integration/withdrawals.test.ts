import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ quiet: true });

const { testKeys } = await import("../support/payout-keys");
process.env.PAYOUT_PUBLIC_KEY = testKeys().publicKey;

const { db } = await import("@/lib/db");
const { getBalances, lockWallet } = await import("@/lib/server/wallet/ledger");
const { savePayoutDetails } = await import("@/lib/server/wallet/payout");
const { getWithdrawalState, requestWithdrawal } = await import("@/lib/server/wallet/withdrawals");

const user = `wd-${randomUUID().slice(0, 8)}`;
const details = { method: "upi", holderName: "Asha Rao", phone: "9876543210", upiId: "asha@okhdfc" };

// Ledger rows are fixed, so an older sale is inserted with its date already set.
const sale = (amountMinor: number, daysAgo: number) =>
  db.$transaction(async (tx) => {
    const { id: walletId } = await lockWallet(tx, user);
    const id = randomUUID();
    const createdAt = new Date(Date.now() - daysAgo * 86_400_000);
    await tx.walletEntry.create({ data: { walletId, bucket: "earnings", kind: "sale", amountMinor, reference: id, idempotencyKey: id, createdAt } });
  });

describe("withdrawing earnings", () => {
  before(async () => {
    await db.user.create({ data: { id: user, name: user, email: `${user}@withdrawal-test.invalid`, emailVerified: true } });
  });
  // The ledger is append-only, so these rows stay on the test branch.
  after(async () => {
    await db.$disconnect();
  });

  it("holds the amount once, and only what is past the hold period", async () => {
    await assert.rejects(requestWithdrawal(user, 20_000), { status: 409 });
    await sale(5_000, 0);
    await savePayoutDetails(user, new Date(), details);
    await assert.rejects(requestWithdrawal(user, 5_000), { status: 400 });
    await assert.rejects(requestWithdrawal(user, 10_000), { status: 409 });
    await sale(30_000, 8);
    const before = (await getBalances(user)).earningsMinor;
    const results = await Promise.allSettled([requestWithdrawal(user, 20_000), requestWithdrawal(user, 20_000)]);
    assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
    assert.equal((await getBalances(user)).earningsMinor, before - 20_000);
    assert.equal((await getWithdrawalState(user)).open, true);
  });

  it("waits after the payout details are replaced", async () => {
    await db.withdrawal.updateMany({ where: { userId: user }, data: { status: "rejected", rejectReason: "test", updatedAt: new Date() } });
    await savePayoutDetails(user, new Date(), details);
    await assert.rejects(requestWithdrawal(user, 10_000), { status: 409 });
  });
});
