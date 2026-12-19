// Paid prompt access control (issue 14) against a migrated database. Uses a
// Neon test branch, never production. Creates throwaway users, prompts and
// purchases and removes them at the end (audit rows stay: they are append-only).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ quiet: true });

const { db } = await import("@/lib/db");
const { publishForTest } = await import("../support/workflow");
const purchases = await import("../support/purchases");
const { getPromptDetail } = await import("@/lib/server/prompt-detail");
const { activeEntitlementPromptIds, hasActiveEntitlement } = await import("@/lib/server/prompt-access");
const { EntitlementError, grantEntitlementForPaidOrder, revokeEntitlementForOrder } = await import(
  "@/lib/server/entitlements"
);

const run = randomUUID().slice(0, 8);
/** Planted in the paid prompt's text; must never appear where a non-buyer can see it. */
const SECRET = `TOPSECRET-${run}-paid-body`;
const users = {
  owner: `pa-owner-${run}`,
  buyer: `pa-buyer-${run}`,
  stranger: `pa-stranger-${run}`,
  reviewer: `pa-reviewer-${run}`,
};
const promptIds: string[] = [];
let paid: { promptId: string; revisionId: string; slug: string };

async function makeUser(id: string, role = "user") {
  await db.user.create({
    data: { id, name: id, email: `${id}@paid-access-test.invalid`, emailVerified: true, role },
  });
}

async function makePaidPrompt(slug: string, body: string, publish = true) {
  const prompt = await db.prompt.create({
    data: { slug, ownerId: users.owner, access: "paid", priceMinor: 49900, currency: "INR" },
  });
  promptIds.push(prompt.id);
  const revision = await db.promptRevision.create({
    data: {
      promptId: prompt.id,
      version: 1,
      authorId: users.owner,
      title: `Paid access test ${slug}`,
      summary: "A public summary.",
      lockedPreview: "A teaser written for buyers.",
      body: { create: { body } },
    },
  });
  if (publish) await publishForTest(db, prompt.id, revision.id);
  return { promptId: prompt.id, revisionId: revision.id, slug };
}

const grant = (orderId: string) => db.$transaction((tx) => grantEntitlementForPaidOrder(tx, { orderId }));
const revoke = (orderId: string, reason: "chargeback" | "fraud" | "staff" = "chargeback") =>
  db.$transaction((tx) => revokeEntitlementForOrder(tx, { orderId, reason }));

async function refusedWith(promise: Promise<unknown>, pattern: RegExp) {
  await assert.rejects(promise, (error: unknown) => error instanceof Error && pattern.test(error.message));
}

const leaks = (value: unknown) => JSON.stringify(value).includes(SECRET);

before(async () => {
  await makeUser(users.owner);
  await makeUser(users.buyer);
  await makeUser(users.stranger);
  await makeUser(users.reviewer, "reviewer");
  paid = await makePaidPrompt(`pa-paid-${run}`, SECRET);
});

after(async () => {
  await purchases.deletePurchasesForTest(db, promptIds);
  await db.prompt.deleteMany({ where: { id: { in: promptIds } } });
  await db.user.deleteMany({ where: { id: { in: Object.values(users) } } });
  await db.$disconnect();
});

describe("orders become paid only with a verified payment", () => {
  it("refuses an order created as paid", async () => {
    await refusedWith(
      db.purchaseOrder.create({
        data: {
          buyerId: users.stranger, promptId: paid.promptId, revisionId: paid.revisionId,
          amountMinor: 49900, currency: "INR", status: "paid", paidAt: new Date(),
          provider: "test", feeBps: 0, platformFeeMinor: 0, creatorEarningsMinor: 49900,
        },
      }),
      /prompy_order_bad_move/,
    );
  });

  it("refuses paid without a captured payment, or with the wrong amount", async () => {
    const { orderId } = await purchases.createOrderForTest(db, { buyerId: users.stranger, ...paid });
    await refusedWith(purchases.markPaidForTest(db, orderId), /prompy_order_unverified/);
    await purchases.capturePaymentForTest(db, orderId, 100);
    await refusedWith(purchases.markPaidForTest(db, orderId), /prompy_order_unverified/);
    await db.purchaseOrder.update({ where: { id: orderId }, data: { status: "cancelled" } });
  });

  it("never grants from a created, attempted, failed, cancelled or expired order", async () => {
    for (const status of ["created", "attempted", "failed", "cancelled", "expired"] as const) {
      const { orderId } = await purchases.createOrderForTest(db, { buyerId: users.stranger, ...paid });
      if (status !== "created") await db.purchaseOrder.update({ where: { id: orderId }, data: { status } });
      await assert.rejects(grant(orderId), (error) => error instanceof EntitlementError && error.code === "order_not_paid", status);
      if (status === "created" || status === "attempted") {
        await db.purchaseOrder.update({ where: { id: orderId }, data: { status: "cancelled" } });
      }
    }
    assert.equal(await hasActiveEntitlement(users.stranger, paid.promptId), false);
  });

  it("refuses forged and unknown order ids", async () => {
    await assert.rejects(grant("not-a-uuid"), (error) => error instanceof EntitlementError && error.code === "invalid_order_id");
    await assert.rejects(grant(randomUUID()), (error) => error instanceof EntitlementError && error.code === "order_not_found");
  });

  it("keeps a paid order's amount, buyer and status fixed", async () => {
    const bought = await purchases.buyForTest(db, { buyerId: users.buyer, ...paid });
    assert.equal(bought.outcome, "granted");
    await refusedWith(db.purchaseOrder.update({ where: { id: bought.orderId }, data: { amountMinor: 1 } }), /prompy_order_bad_move/);
    await refusedWith(db.purchaseOrder.update({ where: { id: bought.orderId }, data: { buyerId: users.stranger } }), /prompy_order_bad_move/);
    // Only deleting the buyer's account may clear the buyer.
    await refusedWith(db.purchaseOrder.update({ where: { id: bought.orderId }, data: { buyerId: null } }), /prompy_order_bad_move/);
  });

  it("clears the buyer when their account is deleted", async () => {
    const leaver = `pa-leaver-${run}`;
    await makeUser(leaver);
    const bought = await purchases.buyForTest(db, { buyerId: leaver, ...paid });
    await db.user.delete({ where: { id: leaver } });
    const order = await db.purchaseOrder.findUniqueOrThrow({ where: { id: bought.orderId } });
    assert.equal(order.buyerId, null);
    assert.equal(order.status, "paid");
    await refusedWith(
      db.purchaseOrder.update({ where: { id: bought.orderId }, data: { status: "failed", paidAt: null } }),
      /prompy_order_bad_move/,
    );
  });
});

describe("entitlements", () => {
  it("refuses an entitlement for someone else's order, even written directly", async () => {
    const order = await db.purchaseOrder.findFirstOrThrow({ where: { buyerId: users.buyer, status: "paid" } });
    await refusedWith(
      db.entitlement.create({
        data: { buyerId: users.stranger, promptId: paid.promptId, revisionId: paid.revisionId, orderId: order.id },
      }),
      /paid order/,
    );
  });

  it("is idempotent for a repeated webhook and reports a second purchase as a duplicate", async () => {
    const order = await db.purchaseOrder.findFirstOrThrow({ where: { buyerId: users.buyer, status: "paid" } });
    const again = await grant(order.id);
    assert.equal(again.outcome, "existing");
    const second = await purchases.createOrderForTest(db, { buyerId: users.buyer, ...paid });
    await purchases.capturePaymentForTest(db, second.orderId);
    await purchases.markPaidForTest(db, second.orderId);
    const duplicate = await grant(second.orderId);
    assert.equal(duplicate.outcome, "duplicate");
    assert.equal(await db.entitlement.count({ where: { buyerId: users.buyer, promptId: paid.promptId } }), 1);
  });

  it("grants once when the same order is delivered in parallel", async () => {
    const other = await makePaidPrompt(`pa-race-${run}`, `race-${run}`);
    const { orderId } = await purchases.createOrderForTest(db, { buyerId: users.stranger, ...other });
    await purchases.capturePaymentForTest(db, orderId);
    await purchases.markPaidForTest(db, orderId);
    const results = await Promise.all([grant(orderId), grant(orderId), grant(orderId)]);
    assert.equal(results.filter((result) => result.outcome === "granted").length, 1);
    assert.equal(await db.entitlement.count({ where: { orderId } }), 1);
  });

  it("writes an audit row for each grant", async () => {
    const entitlement = await db.entitlement.findFirstOrThrow({ where: { buyerId: users.buyer, promptId: paid.promptId } });
    const rows = await db.auditLog.count({ where: { action: "entitlement.granted", targetId: entitlement.id } });
    assert.equal(rows, 1);
  });

  it("checks many prompts in one query", async () => {
    const ids = await activeEntitlementPromptIds(users.buyer, [paid.promptId, randomUUID()]);
    assert.deepEqual([...ids], [paid.promptId]);
  });
});

describe("who reads the paid prompt", () => {
  it("gives the buyer and the owner the text, and never leaks it to anyone else", async () => {
    const owner = await getPromptDetail(paid.slug, users.owner);
    const buyer = await getPromptDetail(paid.slug, users.buyer);
    assert.ok(leaks(owner) && leaks(buyer));
    assert.equal(buyer?.viewer.entitled, true);
    // Straight after the buyer's read, in the same process: nothing is shared.
    for (const viewer of [users.stranger, users.reviewer, null]) {
      const detail = await getPromptDetail(paid.slug, viewer);
      assert.equal(detail?.locked, true);
      assert.ok(!leaks(detail), `leaked to ${viewer}`);
      assert.equal(detail?.lockedPreview, "A teaser written for buyers.");
    }
  });

  it("keeps the text out of the search index", async () => {
    const row = await db.searchDocument.findUnique({ where: { promptId: paid.promptId } });
    assert.ok(row, "published paid prompt is indexed");
    assert.ok(!leaks(row));
    assert.match(row.embedText, /A teaser written for buyers\./);
  });

  it("locks again on the next read after a revocation, and stays revoked", async () => {
    const order = await db.purchaseOrder.findFirstOrThrow({
      where: { buyerId: users.buyer, status: "paid", entitlement: { isNot: null } },
    });
    assert.equal((await revoke(order.id)).outcome, "revoked");
    assert.equal((await revoke(order.id)).outcome, "already_revoked");
    const detail = await getPromptDetail(paid.slug, users.buyer);
    assert.equal(detail?.locked, true);
    assert.ok(!leaks(detail));

    const row = await db.entitlement.findUniqueOrThrow({ where: { orderId: order.id } });
    assert.equal(row.revokeReason, "chargeback");
    await refusedWith(
      db.entitlement.update({ where: { id: row.id }, data: { status: "active", revokedAt: null, revokeReason: null } }),
      /prompy_entitlement_bad_move/,
    );
    assert.equal(await db.auditLog.count({ where: { action: "entitlement.revoked", targetId: row.id } }), 1);
  });

  it("refuses a revocation without one of the allowed reasons", async () => {
    const entitlement = await db.entitlement.findFirstOrThrow({ where: { buyerId: users.stranger } });
    await refusedWith(
      db.entitlement.update({
        where: { id: entitlement.id },
        data: { status: "revoked", revokedAt: new Date(), revokeReason: "refund" },
      }),
      /entitlement_revoked_state/,
    );
    await refusedWith(
      db.entitlement.update({
        where: { id: entitlement.id },
        data: { status: "revoked", revokedAt: new Date(), revokeReason: null },
      }),
      /entitlement_revoked_state/,
    );
  });

  it("lets a buyer buy again after a revocation with a new order", async () => {
    const again = await purchases.buyForTest(db, { buyerId: users.buyer, ...paid });
    assert.equal(again.outcome, "granted");
    assert.equal((await getPromptDetail(paid.slug, users.buyer))?.locked, false);
  });
});
