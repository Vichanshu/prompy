import { config } from "dotenv";
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { PaymentProvider } from "@/lib/payments/provider";
import type { NormalizedEvent, NormalizedPayment } from "@/lib/payments/types";

config({ path: ".env.local", quiet: true });
config({ quiet: true });
// Throwaway gateway settings: the limit is checked before the gateway is called.
process.env.PAYMENT_PROVIDER = "cashfree";
process.env.WALLET_MAX_BALANCE_MINOR = "1000000";
process.env.CASHFREE_CLIENT_ID = "test-id";
process.env.CASHFREE_CLIENT_SECRET = "test-secret";
process.env.CASHFREE_ENV = "sandbox";
process.env.BETTER_AUTH_URL ||= "http://localhost:3000";
delete process.env.VERCEL_ENV;

const { db } = await import("@/lib/db");
const { recordPayment } = await import("@/lib/server/payments/record");
const { PAYMENT_TX } = await import("@/lib/server/payments/transaction");
const { processWebhook } = await import("@/lib/server/payments/webhook");
const { getBalances } = await import("@/lib/server/wallet/ledger");
const { getTopUp, startTopUp } = await import("@/lib/server/wallet/topup");

const run = `topup-${process.pid}-${process.hrtime.bigint()}`;
const users: string[] = [];

async function newUser() {
  const id = `${run}-${users.length}`;
  await db.user.create({ data: { id, name: "Top-up test", email: `${id}@example.test` } });
  users.push(id);
  return id;
}

const newTopUp = async (userId: string) =>
  (await db.walletTopUp.create({ data: { userId, amountMinor: 50_000, provider: "cashfree" }, select: { id: true } })).id;

const captured = (orderId: string, over: Partial<NormalizedPayment> = {}): NormalizedPayment => ({
  orderId,
  providerPaymentId: `${run}-pay-${orderId}`,
  outcome: "captured",
  amountMinor: 50_000,
  currency: "INR",
  method: "upi",
  errorCode: null,
  ...over,
});

const record = (payment: NormalizedPayment) => db.$transaction((tx) => recordPayment(tx, "cashfree", payment), PAYMENT_TX);

let events = 0;
const deliver = (event: NormalizedEvent) =>
  processWebhook({ id: "cashfree" } as PaymentProvider, { eventId: `${run}-e${events++}`, eventType: "test", event, summary: {} });

describe("wallet top-up", () => {
  before(() => assert.ok(process.env.DATABASE_URL, "needs a test database"));
  after(async () => {
    await db.paymentWebhookEvent.deleteMany({ where: { eventId: { startsWith: run } } });
    await db.user.deleteMany({ where: { id: { in: users } } });
    await db.$disconnect();
  });

  it("credits spend balance once, however often and at once the payment arrives", async () => {
    const user = await newUser();
    const id = await newTopUp(user);
    await Promise.all([record(captured(id)), record(captured(id)), record(captured(id))]);
    assert.deepEqual(await getBalances(user), { spendMinor: 50_000, earningsMinor: 0 });
    assert.equal((await getTopUp(user, id)).credited, true);
  });

  it("adds nothing for a wrong amount, a failed attempt or a second payment", async () => {
    const user = await newUser();
    const id = await newTopUp(user);
    assert.equal((await record(captured(id, { amountMinor: 100 }))).outcome, "refused");
    assert.equal((await record(captured(id, { outcome: "failed" }))).outcome, "unchanged");
    assert.equal((await getBalances(user)).spendMinor, 0);
    await record(captured(id));
    assert.equal((await record(captured(id, { providerPaymentId: `${run}-second` }))).outcome, "refused");
    assert.equal((await getBalances(user)).spendMinor, 50_000);
  });

  it("takes the money back after a lost dispute, in either order", async () => {
    for (const disputeFirst of [false, true]) {
      const user = await newUser();
      const id = await newTopUp(user);
      const dispute: NormalizedEvent = { kind: "dispute_lost", orderId: id, disputeId: "d1" };
      const payment: NormalizedEvent = { kind: "payment", payment: captured(id) };
      for (const event of disputeFirst ? [dispute, payment, dispute] : [payment, dispute, dispute]) await deliver(event);
      assert.equal((await getBalances(user)).spendMinor, 0, `disputeFirst=${disputeFirst}`);
      assert.equal((await getTopUp(user, id)).reversed, true);
    }
  });

  it("refuses a top-up the wallet could not hold, before any payment", async () => {
    const user = await newUser();
    await record(captured(await newTopUp(user)));
    await db.walletTopUp.create({ data: { userId: user, amountMinor: 940_000, provider: "cashfree" } });
    await assert.rejects(startTopUp(user, 11_000), { status: 409, message: /₹10000/ });
    assert.equal(await db.walletTopUp.count({ where: { userId: user } }), 2);
  });

  it("reserves integer space for late captures past the checkout window", async () => {
    const user = await newUser();
    const createdAt = new Date(Date.now() - 86_400_000);
    await db.walletTopUp.createMany({
      data: Array.from({ length: 21 }, () => ({ userId: user, amountMinor: 100_000_000, provider: "cashfree", createdAt })),
    });
    const late = await db.walletTopUp.create({ data: { userId: user, amountMinor: 47_483_647, provider: "cashfree", createdAt } });
    await assert.rejects(startTopUp(user, 1_000), { status: 409, message: /earlier payments/ });
    assert.equal(await db.walletTopUp.count({ where: { userId: user } }), 22);
    assert.equal((await record(captured(late.id, { amountMinor: late.amountMinor }))).outcome, "topped_up");
    assert.equal((await getBalances(user)).spendMinor, late.amountMinor);
    await assert.rejects(startTopUp(user, 1_000), { status: 409, message: /earlier payments/ });
  });

  it("keeps a top-up private and its amount fixed", async () => {
    const user = await newUser();
    const id = await newTopUp(user);
    await assert.rejects(getTopUp(await newUser(), id), { status: 404 });
    await assert.rejects(db.walletTopUp.update({ where: { id }, data: { amountMinor: 1 } }), /prompy_wallet_topup/);
  });
});
