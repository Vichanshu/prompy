import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ quiet: true });

process.env.PAYMENT_PROVIDER ??= "cashfree";
process.env.CASHFREE_CLIENT_ID ??= "test-id";
process.env.CASHFREE_CLIENT_SECRET ??= "test-secret";
process.env.CASHFREE_ENV ??= "sandbox";
process.env.PLATFORM_FEE_BPS = "2000";

const { db } = await import("@/lib/db");
const { publishForTest } = await import("../support/workflow");
const purchases = await import("../support/purchases");
const { applyEntry, getBalances } = await import("@/lib/server/wallet/ledger");
const { buyWithWallet } = await import("@/lib/server/wallet/purchase");
const { hasActiveEntitlement } = await import("@/lib/server/prompt-access");

const run = randomUUID().slice(0, 8);
const userIds: string[] = [];
const promptIds: string[] = [];

async function newUser(spendMinor = 0) {
  const id = `buy-${run}-${userIds.length}`;
  await db.user.create({ data: { id, name: id, email: `${id}@purchase-test.invalid`, emailVerified: true } });
  userIds.push(id);
  if (spendMinor) {
    await db.$transaction((tx) =>
      applyEntry(tx, id, { bucket: "spend", kind: "topup", amountMinor: spendMinor, reference: "test", idempotencyKey: `t:${id}` }),
    );
  }
  return id;
}

async function newPrompt(ownerId: string, priceMinor = 50_000) {
  const slug = `buy-${run}-${promptIds.length}`;
  const prompt = await db.prompt.create({ data: { slug, ownerId, access: "paid", priceMinor, currency: "INR" } });
  promptIds.push(prompt.id);
  const revision = await db.promptRevision.create({
    data: {
      promptId: prompt.id, version: 1, authorId: ownerId, title: `Purchase test ${slug}`,
      summary: "A public summary.", lockedPreview: "A teaser.", body: { create: { body: "secret" } },
    },
  });
  await publishForTest(db, prompt.id, revision.id);
  return prompt.id;
}

const buy = (buyer: string, prompt: string, price = 50_000) =>
  buyWithWallet(buyer, prompt, price).then(
    () => 200,
    (error: { status?: number }) => error.status ?? 500,
  );

describe("buying with the wallet", () => {
  before(() => assert.ok(process.env.DATABASE_URL, "needs a test database"));
  after(async () => {
    await purchases.deletePurchasesForTest(db, promptIds);
    await db.prompt.deleteMany({ where: { id: { in: promptIds } } });
    await db.user.deleteMany({ where: { id: { in: userIds } } });
    await db.$disconnect();
  });

  it("moves the money, records the sale and unlocks, once for a double click", async () => {
    const creator = await newUser();
    const buyer = await newUser(80_000);
    const prompt = await newPrompt(creator);
    const results = await Promise.all([buy(buyer, prompt), buy(buyer, prompt)]);
    assert.deepEqual(results.sort(), [200, 409]);
    assert.deepEqual(await getBalances(buyer), { spendMinor: 30_000, earningsMinor: 0 });
    assert.deepEqual(await getBalances(creator), { spendMinor: 0, earningsMinor: 40_000 });
    assert.equal(await hasActiveEntitlement(buyer, prompt), true);
    const order = await db.purchaseOrder.findFirstOrThrow({ where: { buyerId: buyer, promptId: prompt } });
    assert.deepEqual([order.status, order.provider, order.platformFeeMinor], ["paid", "wallet", 10_000]);
    assert.equal(order.environment, "sandbox", "sandbox keys make a test order");
  });

  it("changes nothing when the balance is short, the price differs or it is one's own prompt", async () => {
    const creator = await newUser(90_000);
    const buyer = await newUser(20_000);
    const prompt = await newPrompt(creator);
    assert.equal(await buy(buyer, prompt), 409);
    assert.equal(await buy(buyer, prompt, 100), 409);
    assert.equal(await buy(creator, prompt), 409);
    assert.equal((await getBalances(buyer)).spendMinor, 20_000);
    assert.equal((await getBalances(creator)).earningsMinor, 0);
    assert.equal(await db.purchaseOrder.count({ where: { promptId: prompt } }), 0);
  });

  it("never spends one balance twice across prompts, and two sellers can buy from each other", async () => {
    const a = await newUser(50_000);
    const b = await newUser(50_000);
    const [fromA, fromB, other] = [await newPrompt(a), await newPrompt(b), await newPrompt(await newUser())];
    assert.deepEqual(await Promise.all([buy(a, fromB), buy(b, fromA)]), [200, 200]);
    const shop = await newPrompt(await newUser(), 30_000);
    const results = await Promise.all([buy(a, other), buy(a, shop, 30_000)]);
    assert.equal(results.filter((status) => status === 200).length, 1);
    const left = await getBalances(a);
    assert.ok(left.spendMinor >= 0 && left.earningsMinor >= 0);
  });
});
