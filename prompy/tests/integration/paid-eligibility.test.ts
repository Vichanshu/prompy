import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ quiet: true });
delete process.env.PAID_MIN_STARS;
delete process.env.PAID_MIN_PROMPTS;

const { db } = await import("@/lib/db");
const { publishForTest } = await import("../support/workflow");
const { readPaidEligibility } = await import("@/lib/server/paid-eligibility");

const run = randomUUID().slice(0, 8);
const owner = `el-owner-${run}`;
const fan = `el-fan-${run}`;
const promptIds: string[] = [];

async function publish(access: "free" | "paid") {
  const slug = `el-${run}-${promptIds.length}`;
  const price = access === "paid" ? { priceMinor: 10_000, currency: "INR" } : {};
  const prompt = await db.prompt.create({ data: { slug, ownerId: owner, access, ...price } });
  promptIds.push(prompt.id);
  const revision = await db.promptRevision.create({
    data: { promptId: prompt.id, version: 1, authorId: owner, title: slug, summary: "A summary.", lockedPreview: "A teaser.", body: { create: { body: "text" } } },
  });
  await publishForTest(db, prompt.id, revision.id);
  return prompt.id;
}

describe("paid-listing eligibility", () => {
  before(async () => {
    for (const id of [owner, fan]) await db.user.create({ data: { id, name: id, email: `${id}@eligibility-test.invalid`, emailVerified: true } });
  });
  after(async () => {
    await db.prompt.deleteMany({ where: { id: { in: promptIds } } });
    await db.user.deleteMany({ where: { id: { in: [owner, fan] } } });
    await db.$disconnect();
  });

  it("counts approved free prompts and other people's stars only", async () => {
    const first = await publish("free");
    for (let i = 0; i < 3; i++) await publish("free");
    await publish("paid");
    await db.star.createMany({ data: [{ userId: owner, promptId: first }, { userId: fan, promptId: first }] });
    assert.deepEqual(await readPaidEligibility(owner), { stars: 1, published: 4, minStars: 50, minPublished: 5, allowed: false });
    await publish("free");
    assert.equal((await readPaidEligibility(owner)).allowed, true);
  });
});
