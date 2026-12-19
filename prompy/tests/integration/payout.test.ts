import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ quiet: true });
process.env.PAYOUT_ENCRYPTION_KEY = randomBytes(32).toString("base64");

const { db } = await import("@/lib/db");
const { savePayoutDetails, getPayoutSummary } = await import("@/lib/server/wallet/payout");
const { open, payoutKey } = await import("@/lib/server/wallet/payout-crypto");

const user = `po-${randomUUID().slice(0, 8)}`;
const details = { method: "bank", holderName: "Asha Rao", phone: "9876543210", accountNumber: "123456789012", ifsc: "HDFC0001234" };

describe("saving payout details", () => {
  before(async () => {
    await db.user.create({ data: { id: user, name: user, email: `${user}@payout-test.invalid`, emailVerified: true } });
  });
  after(async () => {
    await db.user.deleteMany({ where: { id: user } });
    await db.$disconnect();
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
    assert.equal(JSON.parse(open(row.sealed, user, payoutKey()!)).accountNumber, "123456789012");
  });

  it("limits how often they change", async () => {
    for (let i = 0; i < 4; i++) await savePayoutDetails(user, new Date(), details);
    await assert.rejects(savePayoutDetails(user, new Date(), details), { status: 429 });
  });
});
