// Wallet ledger (issue 85) against a migrated database. Uses a Neon test
// branch, never production. Ledger rows cannot be deleted, so throwaway users
// are removed and their empty-owner wallets stay behind.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ quiet: true });

const { db } = await import("@/lib/db");
const { applyEntry, getBalances, WalletError } = await import("@/lib/server/wallet/ledger");
const { PAYMENT_TX } = await import("@/lib/server/payments/transaction");

import type { EntryInput } from "@/lib/wallet/rules";

const run = randomUUID().slice(0, 8);
const users = { a: `wl-a-${run}`, b: `wl-b-${run}` };

const entry = (over: Partial<EntryInput> = {}): EntryInput => ({
  bucket: "spend", kind: "topup", amountMinor: 1000, reference: "test", idempotencyKey: `${run}-${randomUUID()}`, ...over,
});
const apply = (userId: string, input: EntryInput) => db.$transaction((tx) => applyEntry(tx, userId, input), PAYMENT_TX);
const code = (expected: string) => (error: unknown) => error instanceof WalletError && error.code === expected;
const refusedWith = (promise: Promise<unknown>, pattern: RegExp) =>
  assert.rejects(promise, (error: unknown) => error instanceof Error && pattern.test(error.message));

before(async () => {
  for (const id of Object.values(users)) {
    await db.user.create({ data: { id, name: id, email: `${id}@wallet-test.invalid`, emailVerified: true } });
  }
});

after(async () => {
  await db.user.deleteMany({ where: { id: { in: Object.values(users) } } });
  await db.$disconnect();
});

describe("wallet ledger", () => {
  it("applies an entry once, however often it is replayed", async () => {
    const top = entry();
    assert.deepEqual(await apply(users.a, top), { outcome: "applied", balanceAfterMinor: 1000 });
    assert.deepEqual(await apply(users.a, top), { outcome: "duplicate", balanceAfterMinor: 1000 });
    assert.deepEqual(await getBalances(users.a), { spendMinor: 1000, earningsMinor: 0 });
    await assert.rejects(apply(users.a, { ...top, amountMinor: 5 }), code("key_conflict"));
    await assert.rejects(apply(users.b, top), code("key_conflict"));
  });

  it("never overspends when debits arrive at once", async () => {
    const debits = Array.from({ length: 5 }, () => apply(users.a, entry({ kind: "purchase", amountMinor: -400 })));
    const results = await Promise.allSettled(debits);
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 2);
    assert.deepEqual(await getBalances(users.a), { spendMinor: 200, earningsMinor: 0 });
  });

  it("keeps earnings and top-ups apart, and lets only a chargeback go negative", async () => {
    await apply(users.a, entry({ kind: "sale", bucket: "earnings", amountMinor: 300 }));
    await assert.rejects(apply(users.a, entry({ kind: "withdrawal_hold", bucket: "earnings", amountMinor: -301 })), code("insufficient_funds"));
    await assert.rejects(apply(users.a, entry({ kind: "withdrawal_hold", amountMinor: -100 })), code("invalid_entry"));
    await apply(users.a, entry({ kind: "chargeback", amountMinor: -500 }));
    assert.deepEqual(await getBalances(users.a), { spendMinor: -300, earningsMinor: 300 });
  });

  it("is enforced by the database even for direct writes", async () => {
    const wallet = await db.wallet.findUniqueOrThrow({ where: { userId: users.a }, include: { entries: true } });
    for (const bucket of ["spend", "earnings"] as const) {
      const sum = wallet.entries.filter((e) => e.bucket === bucket).reduce((total, e) => total + e.amountMinor, 0);
      assert.equal(sum, bucket === "spend" ? wallet.spendMinor : wallet.earningsMinor);
    }
    const [first] = wallet.entries;
    await refusedWith(db.wallet.update({ where: { id: wallet.id }, data: { spendMinor: 999999 } }), /prompy_wallet_balance/);
    await refusedWith(db.walletEntry.update({ where: { id: first.id }, data: { amountMinor: 1 } }), /prompy_wallet_entry_fixed/);
    await refusedWith(db.walletEntry.delete({ where: { id: first.id } }), /prompy_wallet_entry_fixed/);
    await refusedWith(
      db.walletEntry.create({ data: { walletId: wallet.id, ...entry({ bucket: "earnings", kind: "purchase", amountMinor: -10_000 }) } }),
      /prompy_wallet_funds/,
    );
    await refusedWith(db.walletEntry.create({ data: { walletId: wallet.id, ...entry({ bucket: "earnings" }) } }), /wallet_entry_shape/);
  });
});
