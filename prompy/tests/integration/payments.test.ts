// Payment gateway integration (issue 15) against a migrated database. Uses a
// Neon test branch, never production. The gateway itself is never called for
// real: events are built by hand and fed to the same recording and webhook
// code the live route uses. Throwaway rows are removed at the end (audit rows
// stay: they are append-only).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ quiet: true });
// A configured provider with throwaway keys: checkout makes its order first and only then calls the gateway.
process.env.PAYMENT_PROVIDER = "cashfree";
process.env.CASHFREE_CLIENT_ID = "test-id";
process.env.CASHFREE_CLIENT_SECRET = "test-secret";
process.env.CASHFREE_ENV = "sandbox";
process.env.PLATFORM_FEE_BPS = "2000";
process.env.BETTER_AUTH_URL ||= "http://localhost:3000";
delete process.env.VERCEL_ENV;

const { db } = await import("@/lib/db");
const { publishForTest } = await import("../support/workflow");
const purchases = await import("../support/purchases");
const { hasActiveEntitlement } = await import("@/lib/server/prompt-access");
const { recordPayment } = await import("@/lib/server/payments/record");
const { processWebhook } = await import("@/lib/server/payments/webhook");
const { startCheckout } = await import("@/lib/server/payments/checkout");
const { getOrderStatus } = await import("@/lib/server/payments/confirm");
const { HttpError } = await import("@/lib/server/http-error");
const { PAYMENT_TX } = await import("@/lib/server/payments/transaction");

import type { NormalizedPayment, VerifiedWebhook } from "@/lib/payments/types";

const run = randomUUID().slice(0, 8);
const users = { owner: `pg-owner-${run}`, buyer: `pg-buyer-${run}`, other: `pg-other-${run}` };
const promptIds: string[] = [];
const PROVIDER = "test";
const fake = { id: PROVIDER } as never;

async function makeUser(id: string) {
  await db.user.create({ data: { id, name: id, email: `${id}@payments-test.invalid`, emailVerified: true } });
}

async function makePaidPrompt(slug: string, priceMinor = 49900) {
  const prompt = await db.prompt.create({ data: { slug, ownerId: users.owner, access: "paid", priceMinor, currency: "INR" } });
  promptIds.push(prompt.id);
  const revision = await db.promptRevision.create({
    data: {
      promptId: prompt.id, version: 1, authorId: users.owner, title: `Payments test ${slug}`,
      summary: "A public summary.", lockedPreview: "A teaser.", body: { create: { body: `secret-${run}` } },
    },
  });
  await publishForTest(db, prompt.id, revision.id);
  return { promptId: prompt.id, revisionId: revision.id, slug };
}

const payment = (orderId: string, over: Partial<NormalizedPayment> = {}): NormalizedPayment => ({
  orderId, providerPaymentId: `pay-${randomUUID()}`, outcome: "captured", amountMinor: 49900, currency: "INR", method: "upi", errorCode: null, ...over,
});
const record = (p: NormalizedPayment, provider = PROVIDER) => db.$transaction((tx) => recordPayment(tx, provider, p), PAYMENT_TX);

const verified = (event: VerifiedWebhook["event"], eventId = `evt-${randomUUID()}`): VerifiedWebhook => ({
  eventId, eventType: "TEST_EVENT", event, summary: { type: "TEST_EVENT" },
});

async function newOrder(buyerId = users.buyer, prompt = paidPrompt, amountMinor = 49900) {
  return (await purchases.createOrderForTest(db, { buyerId, promptId: prompt.promptId, revisionId: prompt.revisionId, amountMinor })).orderId;
}
async function cleanOrders() {
  await purchases.deletePurchasesForTest(db, promptIds);
  await db.paymentWebhookEvent.deleteMany({ where: { provider: PROVIDER } });
}

let paidPrompt: Awaited<ReturnType<typeof makePaidPrompt>>;

before(async () => {
  for (const id of Object.values(users)) await makeUser(id);
  paidPrompt = await makePaidPrompt(`pg-paid-${run}`);
});

after(async () => {
  await cleanOrders();
  await db.paymentWebhookEvent.deleteMany({ where: { provider: "cashfree" } });
  await db.prompt.deleteMany({ where: { id: { in: promptIds } } });
  await db.user.deleteMany({ where: { id: { in: Object.values(users) } } });
  await db.$disconnect();
});

describe("recordPayment", () => {
  it("turns a captured payment for the exact amount into a paid order and access", async () => {
    await cleanOrders();
    const orderId = await newOrder();
    assert.equal(await hasActiveEntitlement(users.buyer, paidPrompt.promptId), false);
    const result = await record(payment(orderId));
    assert.deepEqual(result, { outcome: "paid", grant: "granted" });
    assert.equal(await hasActiveEntitlement(users.buyer, paidPrompt.promptId), true);
    const order = await db.purchaseOrder.findUniqueOrThrow({ where: { id: orderId } });
    assert.equal(order.status, "paid");
    assert.ok(order.paidAt);
  });

  it("is idempotent: the same payment again changes nothing", async () => {
    await cleanOrders();
    const orderId = await newOrder();
    const p = payment(orderId);
    assert.equal((await record(p)).outcome, "paid");
    assert.deepEqual(await record(p), { outcome: "unchanged" });
    assert.equal(await db.payment.count({ where: { orderId } }), 1);
    assert.equal(await db.entitlement.count({ where: { orderId } }), 1);
  });

  it("refuses a wrong amount and grants nothing", async () => {
    await cleanOrders();
    const orderId = await newOrder();
    assert.deepEqual(await record(payment(orderId, { amountMinor: 100 })), { outcome: "refused", code: "amount_mismatch" });
    assert.equal(await hasActiveEntitlement(users.buyer, paidPrompt.promptId), false);
    assert.equal((await db.purchaseOrder.findUniqueOrThrow({ where: { id: orderId } })).status, "created");
    assert.equal(await db.payment.count({ where: { orderId } }), 0);
    assert.equal(await db.auditLog.count({ where: { action: "payment.amount_mismatch", targetId: orderId } }), 1);
  });

  it("refuses a wrong currency, an unknown order and another provider's order", async () => {
    await cleanOrders();
    const orderId = await newOrder();
    assert.deepEqual(await record(payment(orderId, { currency: "USD" })), { outcome: "refused", code: "currency_mismatch" });
    assert.deepEqual(await record(payment(randomUUID())), { outcome: "refused", code: "unknown_order" });
    assert.deepEqual(await record(payment(orderId), "somebody-else"), { outcome: "refused", code: "provider_mismatch" });
    assert.equal(await hasActiveEntitlement(users.buyer, paidPrompt.promptId), false);
  });

  it("keeps a failed attempt open so the buyer can pay again", async () => {
    await cleanOrders();
    const orderId = await newOrder();
    assert.deepEqual(await record(payment(orderId, { outcome: "failed", errorCode: "DECLINED" })), { outcome: "failed_recorded" });
    assert.equal((await db.purchaseOrder.findUniqueOrThrow({ where: { id: orderId } })).status, "attempted");
    assert.equal((await record(payment(orderId))).outcome, "paid");
  });

  it("never moves a captured payment back to failed", async () => {
    await cleanOrders();
    const orderId = await newOrder();
    const p = payment(orderId);
    await record(p);
    assert.deepEqual(await record({ ...p, outcome: "failed", errorCode: "LATE" }), { outcome: "unchanged" });
    assert.equal((await db.payment.findFirstOrThrow({ where: { orderId } })).status, "captured");
    assert.equal(await hasActiveEntitlement(users.buyer, paidPrompt.promptId), true);
  });

  it("does not trust a payment id the provider reported as failed and then captured", async () => {
    await cleanOrders();
    const orderId = await newOrder();
    const p = payment(orderId);
    await record({ ...p, outcome: "failed" });
    assert.deepEqual(await record(p), { outcome: "refused", code: "payment_conflict" });
    assert.equal(await hasActiveEntitlement(users.buyer, paidPrompt.promptId), false);
  });

  it("refuses a payment id that belongs to another order", async () => {
    await cleanOrders();
    const first = await newOrder(users.buyer);
    const second = await newOrder(users.other);
    const p = payment(first);
    await record(p);
    assert.deepEqual(await record({ ...p, orderId: second }), { outcome: "refused", code: "payment_conflict" });
    assert.equal(await hasActiveEntitlement(users.other, paidPrompt.promptId), false);
  });

  it("honours a payment captured after the order was closed", async () => {
    await cleanOrders();
    for (const status of ["cancelled", "expired"] as const) {
      const orderId = await newOrder(status === "cancelled" ? users.buyer : users.other);
      await db.purchaseOrder.update({ where: { id: orderId }, data: { status } });
      assert.deepEqual(await record(payment(orderId)), { outcome: "paid", grant: "granted" }, status);
    }
    assert.equal(await hasActiveEntitlement(users.buyer, paidPrompt.promptId), true);
    assert.equal(await hasActiveEntitlement(users.other, paidPrompt.promptId), true);
  });

  it("flags a second purchase of the same prompt instead of granting twice", async () => {
    await cleanOrders();
    const first = await newOrder();
    await record(payment(first));
    // A second order can only exist once the first is no longer open.
    const second = await newOrder();
    assert.deepEqual(await record(payment(second)), { outcome: "paid", grant: "duplicate" });
    assert.equal(await db.entitlement.count({ where: { buyerId: users.buyer, promptId: paidPrompt.promptId } }), 1);
    assert.equal(await db.auditLog.count({ where: { action: "payment.duplicate_purchase", targetId: second } }), 1);
  });

  it("flags a second captured payment on a paid order and keeps it on record", async () => {
    await cleanOrders();
    const orderId = await newOrder();
    await record(payment(orderId));
    assert.deepEqual(await record(payment(orderId)), { outcome: "refused", code: "second_payment" });
    assert.equal(await db.payment.count({ where: { orderId, status: "captured" } }), 2);
  });

  it("ignores pending attempts", async () => {
    await cleanOrders();
    const orderId = await newOrder();
    assert.deepEqual(await record(payment(orderId, { outcome: "pending" })), { outcome: "ignored" });
    assert.equal(await db.payment.count({ where: { orderId } }), 0);
  });

  it("is safe when a webhook and a confirm record the same payment at once", async () => {
    await cleanOrders();
    const orderId = await newOrder();
    const p = payment(orderId);
    const results = await Promise.all(Array.from({ length: 6 }, () => record(p)));
    assert.equal(results.filter((r) => r.outcome === "paid").length, 1);
    assert.equal(results.filter((r) => r.outcome === "unchanged").length, 5);
    assert.equal(await db.payment.count({ where: { orderId } }), 1);
    assert.equal(await db.entitlement.count({ where: { orderId } }), 1);
  });
});

describe("payment webhook processing", () => {
  it("stores an event once and handles it once", async () => {
    await cleanOrders();
    const orderId = await newOrder();
    const event = verified({ kind: "payment", payment: payment(orderId) });
    assert.deepEqual(await processWebhook(fake, event), { result: "processed" });
    assert.deepEqual(await processWebhook(fake, event), { result: "duplicate" });
    assert.equal(await db.paymentWebhookEvent.count({ where: { provider: PROVIDER, eventId: event.eventId } }), 1);
    const stored = await db.paymentWebhookEvent.findFirstOrThrow({ where: { provider: PROVIDER, eventId: event.eventId } });
    assert.equal(stored.status, "processed");
    assert.ok(stored.processedAt);
  });

  it("survives the same delivery arriving many times at once", async () => {
    await cleanOrders();
    const orderId = await newOrder();
    const event = verified({ kind: "payment", payment: payment(orderId) });
    const results = await Promise.all(Array.from({ length: 8 }, () => processWebhook(fake, event)));
    assert.equal(results.filter((r) => r.result === "processed").length, 1);
    assert.equal(results.filter((r) => r.result === "duplicate").length, 7);
    assert.equal(await db.entitlement.count({ where: { orderId } }), 1);
    assert.equal(await db.paymentWebhookEvent.count({ where: { provider: PROVIDER } }), 1);
  });

  it("handles two different events for the same payment without double granting", async () => {
    await cleanOrders();
    const orderId = await newOrder();
    const p = payment(orderId);
    const a = await processWebhook(fake, verified({ kind: "payment", payment: p }));
    const b = await processWebhook(fake, verified({ kind: "payment", payment: p }));
    assert.deepEqual([a.result, b.result], ["processed", "processed"]);
    assert.equal(await db.entitlement.count({ where: { orderId } }), 1);
    assert.equal(await db.payment.count({ where: { orderId } }), 1);
  });

  it("records a refused event for staff and stays retryable", async () => {
    await cleanOrders();
    const orderId = await newOrder();
    const event = verified({ kind: "payment", payment: payment(orderId, { amountMinor: 1 }) });
    assert.deepEqual(await processWebhook(fake, event), { result: "refused", code: "amount_mismatch" });
    const stored = await db.paymentWebhookEvent.findFirstOrThrow({ where: { provider: PROVIDER, eventId: event.eventId } });
    assert.equal(stored.status, "failed");
    assert.equal(stored.error, "amount_mismatch");
    // A retry of a failed event is processed again, not skipped as a duplicate.
    assert.deepEqual(await processWebhook(fake, event), { result: "refused", code: "amount_mismatch" });
    assert.equal(await hasActiveEntitlement(users.buyer, paidPrompt.promptId), false);
  });

  it("stores ignored events, with a flag for ones staff should see", async () => {
    await cleanOrders();
    const quiet = verified({ kind: "ignored", reason: "unhandled_event" });
    const flagged = verified({ kind: "ignored", reason: "dispute_open", flag: true });
    assert.deepEqual(await processWebhook(fake, quiet), { result: "ignored" });
    assert.deepEqual(await processWebhook(fake, flagged), { result: "ignored" });
    assert.deepEqual(await processWebhook(fake, flagged), { result: "duplicate" });
    const rows = await db.paymentWebhookEvent.findMany({ where: { provider: PROVIDER }, orderBy: { receivedAt: "asc" } });
    assert.deepEqual(rows.map((r) => [r.status, r.error]), [["ignored", "unhandled_event"], ["ignored", "flag:dispute_open"]]);
  });

  it("revokes access when a dispute is lost, once, and never for another provider's order", async () => {
    await cleanOrders();
    const orderId = await newOrder();
    await processWebhook(fake, verified({ kind: "payment", payment: payment(orderId) }));
    assert.equal(await hasActiveEntitlement(users.buyer, paidPrompt.promptId), true);

    const lost = verified({ kind: "dispute_lost", orderId, disputeId: "d1" });
    assert.deepEqual(await processWebhook({ id: "somebody-else" } as never, lost), { result: "refused", code: "unknown_order" });
    assert.equal(await hasActiveEntitlement(users.buyer, paidPrompt.promptId), true);

    assert.deepEqual(await processWebhook(fake, lost), { result: "processed" });
    assert.equal(await hasActiveEntitlement(users.buyer, paidPrompt.promptId), false);
    assert.deepEqual(await processWebhook(fake, lost), { result: "duplicate" });
    const entitlement = await db.entitlement.findFirstOrThrow({ where: { orderId } });
    assert.equal(entitlement.status, "revoked");
    assert.equal(entitlement.revokeReason, "chargeback");
    // Revoked stays revoked: a repeated success event cannot bring it back.
    await processWebhook(fake, verified({ kind: "payment", payment: payment(orderId, { providerPaymentId: "again" }) }));
    assert.equal(await hasActiveEntitlement(users.buyer, paidPrompt.promptId), false);
  });

  it("keeps a dispute that arrives before the payment and never grants for that order", async () => {
    await cleanOrders();
    const orderId = await newOrder();
    assert.deepEqual(await processWebhook(fake, verified({ kind: "dispute_lost", orderId, disputeId: "d2" })), { result: "processed" });
    assert.ok((await db.purchaseOrder.findUniqueOrThrow({ where: { id: orderId } })).disputeLostAt);
    // The capture is still recorded (the money was taken) but gives no access, by webhook or by confirm.
    assert.deepEqual(await record(payment(orderId)), { outcome: "paid", grant: "blocked_dispute" });
    assert.equal((await db.purchaseOrder.findUniqueOrThrow({ where: { id: orderId } })).status, "paid");
    assert.equal(await db.entitlement.count({ where: { orderId } }), 0);
    assert.equal(await hasActiveEntitlement(users.buyer, paidPrompt.promptId), false);
    assert.equal(await db.auditLog.count({ where: { action: "payment.captured_after_dispute", targetId: orderId } }), 1);
  });
});

describe("payment table rules", () => {
  const refusedWith = (promise: Promise<unknown>, pattern: RegExp) =>
    assert.rejects(promise, (error: unknown) => error instanceof Error && pattern.test(error.message));

  it("fixes a payment's identity and only moves it forward", async () => {
    await cleanOrders();
    const orderId = await newOrder();
    await record(payment(orderId, { outcome: "failed" }));
    const failed = await db.payment.findFirstOrThrow({ where: { orderId } });
    await refusedWith(db.payment.update({ where: { id: failed.id }, data: { amountMinor: 1 } }), /prompy_payment_bad_move/);
    await refusedWith(db.payment.update({ where: { id: failed.id }, data: { providerPaymentId: "x" } }), /prompy_payment_bad_move/);
    await refusedWith(db.payment.update({ where: { id: failed.id }, data: { status: "captured", capturedAt: new Date() } }), /prompy_payment_bad_move/);
  });

  it("requires captured_at exactly for captured payments, and the order's provider and currency", async () => {
    await cleanOrders();
    const orderId = await newOrder();
    const base = { orderId, provider: PROVIDER, amountMinor: 49900, currency: "INR" };
    await refusedWith(db.payment.create({ data: { ...base, providerPaymentId: "a1", status: "captured" } }), /payment_captured_at_state/);
    await refusedWith(db.payment.create({ data: { ...base, providerPaymentId: "a2", status: "failed", capturedAt: new Date() } }), /payment_captured_at_state/);
    await refusedWith(db.payment.create({ data: { ...base, provider: "other", providerPaymentId: "a3", status: "failed" } }), /prompy_payment_bad_move/);
    await refusedWith(db.payment.create({ data: { ...base, currency: "USD", providerPaymentId: "a4", status: "failed" } }), /prompy_payment_bad_move/);
  });

  it("makes ids unique per provider, not globally", async () => {
    await cleanOrders();
    const orderId = await newOrder();
    await record(payment(orderId, { providerPaymentId: "shared-id", outcome: "failed" }));
    await refusedWith(
      db.payment.create({ data: { orderId, provider: PROVIDER, providerPaymentId: "shared-id", status: "failed", amountMinor: 49900, currency: "INR" } }),
      /Unique constraint|duplicate key/,
    );
  });

  it("keeps the fee split consistent and fixed", async () => {
    await cleanOrders();
    await refusedWith(
      db.purchaseOrder.create({
        data: {
          buyerId: users.buyer, promptId: paidPrompt.promptId, revisionId: paidPrompt.revisionId, amountMinor: 49900,
          currency: "INR", provider: PROVIDER, feeBps: 2000, platformFeeMinor: 1, creatorEarningsMinor: 1,
        },
      }),
      /purchase_order_fee_split/,
    );
    const orderId = await newOrder();
    await refusedWith(db.purchaseOrder.update({ where: { id: orderId }, data: { feeBps: 100 } }), /prompy_order_bad_move/);
    await refusedWith(db.purchaseOrder.update({ where: { id: orderId }, data: { provider: "other" } }), /prompy_order_bad_move/);
  });

  it("keeps stored webhook errors short", async () => {
    const base = { provider: PROVIDER, eventType: "TEST_EVENT", payload: {}, status: "failed" as const };
    await refusedWith(
      db.paymentWebhookEvent.create({ data: { ...base, eventId: `long-${run}`, error: "x".repeat(201) } }),
      /payment_webhook_event_error_length/,
    );
    await db.paymentWebhookEvent.create({ data: { ...base, eventId: `ok-${run}`, error: "x".repeat(200) } });
  });

  it("sets the provider order id once", async () => {
    await cleanOrders();
    const orderId = await newOrder();
    await db.purchaseOrder.update({ where: { id: orderId }, data: { providerOrderId: "cf-1" } });
    await refusedWith(db.purchaseOrder.update({ where: { id: orderId }, data: { providerOrderId: "cf-2" } }), /prompy_order_bad_move/);
  });
});

describe("checkout", () => {
  const checkoutAttempt = (userId: string, promptId: string) =>
    startCheckout(userId, promptId).then(
      () => ({ status: 200 }),
      (error: unknown) => ({ status: error instanceof HttpError ? error.status : 500 }),
    );

  it("makes one order with the fee split frozen, and reuses it on a retry", async () => {
    await cleanOrders();
    await db.paymentWebhookEvent.deleteMany({ where: { provider: "cashfree" } });
    // The gateway is unreachable with throwaway keys, so the answer is 502 after the order exists.
    assert.equal((await checkoutAttempt(users.buyer, paidPrompt.promptId)).status, 502);
    assert.equal((await checkoutAttempt(users.buyer, paidPrompt.promptId)).status, 502);
    const orders = await db.purchaseOrder.findMany({ where: { buyerId: users.buyer, promptId: paidPrompt.promptId } });
    assert.equal(orders.length, 1);
    const [order] = orders;
    assert.equal(order.provider, "cashfree");
    assert.equal(order.amountMinor, 49900);
    assert.equal(order.feeBps, 2000);
    assert.equal(order.platformFeeMinor, 9980);
    assert.equal(order.creatorEarningsMinor, 39920);
    assert.equal(order.revisionId, paidPrompt.revisionId);
  });

  it("never replaces an out-of-date open order while the provider cannot confirm it is closed", async () => {
    await cleanOrders();
    const prompt = await makePaidPrompt(`pg-price-${run}`, 30000);
    assert.equal((await checkoutAttempt(users.buyer, prompt.promptId)).status, 502);
    await db.prompt.update({ where: { id: prompt.promptId }, data: { priceMinor: 40000 } });
    // The old order is stale now, but the gateway cannot be reached to close it, so it stays the only open order.
    assert.equal((await checkoutAttempt(users.buyer, prompt.promptId)).status, 502);
    const orders = await db.purchaseOrder.findMany({ where: { promptId: prompt.promptId } });
    assert.deepEqual(orders.map((o) => [o.amountMinor, o.status]), [[30000, "created"]]);
  });

  it("refuses the owner, a buyer who already owns it, free and unknown prompts", async () => {
    await cleanOrders();
    assert.equal((await checkoutAttempt(users.owner, paidPrompt.promptId)).status, 409);
    assert.equal((await checkoutAttempt(users.buyer, randomUUID())).status, 404);
    assert.equal((await checkoutAttempt(users.buyer, "not-a-uuid")).status, 404);
    const orderId = await newOrder();
    await record(payment(orderId));
    assert.equal((await checkoutAttempt(users.buyer, paidPrompt.promptId)).status, 409);
    const free = await db.prompt.create({ data: { slug: `pg-free-${run}`, ownerId: users.owner, access: "free" } });
    promptIds.push(free.id);
    assert.equal((await checkoutAttempt(users.other, free.id)).status, 404);
  });

  it("reports access that came from another order for the same prompt", async () => {
    await cleanOrders();
    const older = await newOrder();
    await db.purchaseOrder.update({ where: { id: older }, data: { status: "cancelled" } });
    const newer = await newOrder();
    await record(payment(newer));
    assert.equal((await getOrderStatus(users.buyer, older)).unlocked, true);
  });

  it("never reveals another buyer's order", async () => {
    await cleanOrders();
    const orderId = await newOrder(users.buyer);
    assert.equal((await getOrderStatus(users.buyer, orderId)).status, "created");
    await assert.rejects(getOrderStatus(users.other, orderId), (error: unknown) => error instanceof HttpError && error.status === 404);
    await assert.rejects(getOrderStatus(users.buyer, "nope"), (error: unknown) => error instanceof HttpError && error.status === 404);
  });
});
