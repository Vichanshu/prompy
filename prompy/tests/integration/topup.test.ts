import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { db } from "@/lib/db";
import type { PaymentProvider } from "@/lib/payments/provider";
import type { NormalizedEvent, NormalizedPayment } from "@/lib/payments/types";
import { recordPayment } from "@/lib/server/payments/record";
import { PAYMENT_TX } from "@/lib/server/payments/transaction";
import { processWebhook } from "@/lib/server/payments/webhook";
import { getBalances } from "@/lib/server/wallet/ledger";
import { getTopUp } from "@/lib/server/wallet/topup";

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

  it("keeps a top-up private and its amount fixed", async () => {
    const user = await newUser();
    const id = await newTopUp(user);
    await assert.rejects(getTopUp(await newUser(), id), { status: 404 });
    await assert.rejects(db.walletTopUp.update({ where: { id }, data: { amountMinor: 1 } }), /prompy_wallet_topup/);
  });
});
