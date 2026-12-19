import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ quiet: true });
const { openSealed, testKeys } = await import("../support/payout-keys");
const keys = testKeys();
process.env.PAYOUT_PUBLIC_KEY = keys.publicKey;

const { db } = await import("@/lib/db");
const { applyEntry } = await import("@/lib/server/wallet/ledger");
const { savePayoutDetails, getPayoutSummary } = await import("@/lib/server/wallet/payout");

const user = `po-${randomUUID().slice(0, 8)}`;
const details = { method: "bank", holderName: "Asha Rao", phone: "9876543210", accountNumber: "123456789012", ifsc: "HDFC0001234" };

describe("saving payout details", () => {
  before(async () => {
    await db.user.create({ data: { id: user, name: user, email: `${user}@payout-test.invalid`, emailVerified: true } });
  });
  after(async () => {
    await db.$disconnect();
  });

  it("asks for nothing before there are earnings", async () => {
    await assert.rejects(savePayoutDetails(user, new Date(), details), { status: 409 });
    await db.$transaction((tx) => applyEntry(tx, user, { bucket: "earnings", kind: "sale", amountMinor: 1_000, reference: user, idempotencyKey: `sale:${user}` }));
  });

  it("needs a recent sign-in", async () => {
    await assert.rejects(savePayoutDetails(user, new Date(Date.now() - 2 * 3_600_000), details), { status: 403 });
    assert.equal(await getPayoutSummary(user), null);
  });

  it("stores the details sealed and shows them masked", async () => {
    const saved = await savePayoutDetails(user, new Date(), details);
    assert.equal(saved.masked, "Bank account ending 9012, IFSC HDFC0001234");
    const row = await db.payoutDetail.findUniqueOrThrow({ where: { userId: user } });
    assert.ok(!row.sealed.includes("123456789012") && !row.masked.includes("123456789012"));
    assert.equal(JSON.parse(openSealed(row.sealed, user, keys.privateKey)).accountNumber, "123456789012");
  });

  it("limits how often they change", async () => {
    for (let i = 0; i < 4; i++) await savePayoutDetails(user, new Date(), details);
    await assert.rejects(savePayoutDetails(user, new Date(), details), { status: 429 });
  });
});
