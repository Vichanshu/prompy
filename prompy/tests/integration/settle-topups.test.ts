// Needs a migrated Neon TEST branch. The gateway is a stand-in; nothing leaves this machine.
import { config } from "dotenv";
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { PaymentProvider } from "@/lib/payments/provider";
import type { NormalizedPayment } from "@/lib/payments/types";

config({ path: ".env.local", quiet: true });
config({ quiet: true });
if (!process.env.DATABASE_URL || /ep-curly-mode/.test(process.env.DATABASE_URL)) throw new Error("Set DATABASE_URL to a Neon TEST branch.");
process.env.CRON_SECRET = "c".repeat(40);

const { db } = await import("@/lib/db");
const { settleTopUps } = await import("@/lib/server/wallet/settle");
const { getBalances } = await import("@/lib/server/wallet/ledger");
const route = await import("@/app/api/internal/payment-check/route");

const run = `settle-${process.pid}-${process.hrtime.bigint()}`;
const user = `${run}-user`;

const newTopUp = (ageMinutes: number) =>
  db.walletTopUp.create({
    data: { userId: user, amountMinor: 50_000, provider: "cashfree", createdAt: new Date(Date.now() - ageMinutes * 60_000) },
    select: { id: true, provider: true, createdAt: true },
  });

const paid = (orderId: string): NormalizedPayment => ({
  orderId, providerPaymentId: `${run}-${orderId}`, outcome: "captured", amountMinor: 50_000, currency: "INR", method: "upi", errorCode: null,
});

function gateway(over: Partial<PaymentProvider>) {
  const closed: string[] = [];
  const provider = {
    id: "cashfree",
    closeOrder: async (id: string) => (closed.push(id), "closed" as const),
    listOrderPayments: async (id: string) => [paid(id)],
    ...over,
  } as unknown as PaymentProvider;
  return { closed, options: { findProvider: () => provider } };
}

describe("checking unpaid top-ups", () => {
  before(async () => {
    await db.user.create({ data: { id: user, name: "Settle test", email: `${user}@example.test` } });
  });
  after(async () => {
    await db.user.deleteMany({ where: { id: user } });
    await db.$disconnect();
  });

  it("credits a paid top-up once without closing one still being paid", async () => {
    const topUp = await newTopUp(2);
    const { closed, options } = gateway({});
    assert.equal((await settleTopUps([topUp], options)).credited, 1);
    assert.equal((await settleTopUps([topUp], options)).credited, 0);
    assert.deepEqual(closed, []);
    assert.equal((await getBalances(user)).spendMinor, 50_000);
  });

  it("removes an expired order that can no longer be paid", async () => {
    const topUp = await newTopUp(120);
    const totals = await settleTopUps([topUp], gateway({}).options);
    assert.deepEqual([totals.closed, totals.credited], [1, 0]);
    assert.equal(await db.walletTopUp.count({ where: { id: topUp.id } }), 0);
  });

  it("keeps the top-up when the gateway cannot answer, and stops at the deadline", async () => {
    const topUp = await newTopUp(2);
    const broken = gateway({ listOrderPayments: async () => { throw new Error("down"); } }).options;
    assert.equal((await settleTopUps([topUp], broken)).failed, 1);
    assert.equal(await db.walletTopUp.count({ where: { id: topUp.id } }), 1);
    assert.equal((await settleTopUps([topUp], { ...broken, deadline: Date.now() - 1 })).budgetReached, true);
  });

  it("counts a refused payment as a failure", async () => {
    const topUp = await newTopUp(2);
    const wrong = gateway({ listOrderPayments: async (id) => [{ ...paid(id), amountMinor: 1 }] }).options;
    assert.equal((await settleTopUps([topUp], wrong)).failed, 1);
  });

  it("stops waiting on a slow gateway and notes that it asked", async () => {
    const topUp = await newTopUp(2);
    const slow = gateway({ listOrderPayments: () => new Promise((resolve) => setTimeout(() => resolve([]), 4000)) }).options;
    const started = Date.now();
    const totals = await settleTopUps([topUp], { ...slow, deadline: Date.now() + 1500 });
    assert.deepEqual([totals.failed, totals.budgetReached], [1, true]);
    assert.ok(Date.now() - started < 3500);
    const row = await db.walletTopUp.findUnique({ where: { id: topUp.id }, select: { lastCheckedAt: true } });
    assert.ok(row?.lastCheckedAt);
  });

  it("hides the daily route without the secret", async () => {
    const response = await route.GET(new Request("https://example.test/api/internal/payment-check"));
    assert.equal(response.status, 404);
  });
});
