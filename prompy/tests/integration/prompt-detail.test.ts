// Runs against a migrated database (npm run db:migrate:deploy). Creates throwaway
// users and prompts, and removes everything it made when it finishes.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ quiet: true });

const { db } = await import("@/lib/db");
const { publishForTest } = await import("../support/workflow");
const { getPromptDetail } = await import("@/lib/server/prompt-detail");
const { revokeEntitlementForOrder } = await import("@/lib/server/entitlements");
const { buyForTest, deletePurchasesForTest } = await import("../support/purchases");

const run = randomUUID().slice(0, 8);
const SECRET = `paid-body-${run}`;
const VARIANT_SECRET = `paid-variant-body-${run}`;
const users = { owner: `owner-${run}`, buyer: `buyer-${run}`, visitor: `visitor-${run}` };
const slugs = { free: `free-${run}`, paid: `paid-${run}`, draft: `draft-${run}`, long: `long-${run}` };
const TAIL = `last-line-${run}`;
const LONG_BODY = `${Array.from({ length: 20 }, (_, i) => `Line ${i + 1}: write about {topic_${i}} for {audience} in plain words.`).join("\n")}\n${TAIL}`;
const promptIds: string[] = [];
let paidOrderId = "";

async function makeUser(id: string) {
  await db.user.create({
    data: { id, name: id, email: `${id}@detail-test.invalid`, emailVerified: true },
  });
}

/** A prompt published through the real lifecycle, so the database triggers accept it. */
async function makePrompt(options: {
  slug: string;
  access: "free" | "paid";
  body: string;
  publish: boolean;
  variant?: { model: string; body: string };
}) {
  const paid = options.access === "paid";
  const prompt = await db.prompt.create({
    data: {
      slug: options.slug,
      ownerId: users.owner,
      access: options.access,
      priceMinor: paid ? 49900 : null,
      currency: paid ? "INR" : null,
    },
  });
  promptIds.push(prompt.id);
  const revision = await db.promptRevision.create({
    data: {
      promptId: prompt.id,
      version: 1,
      authorId: users.owner,
      title: `Detail test ${options.slug}`,
      lockedPreview: paid ? "A teaser anyone may read." : null,
      bestModel: "Claude Sonnet",
      body: { create: { body: options.body } },
    },
  });
  const variant = options.variant
    ? await db.promptVariant.create({
        data: {
          revisionId: revision.id,
          modelName: options.variant.model,
          position: 1,
          body: { create: { body: options.variant.body } },
        },
      })
    : null;
  await db.example.create({
    data: {
      revisionId: revision.id,
      output: "A landing page.",
      outputKind: "website",
      outputUrl: "https://example.com/",
    },
  });
  if (variant) {
    await db.example.create({
      data: { revisionId: revision.id, variantId: variant.id, output: "Variant output." },
    });
  }
  if (options.publish) {
    await publishForTest(db, prompt.id, revision.id);
  }
  return { promptId: prompt.id, revisionId: revision.id };
}

before(async () => {
  await Promise.all(Object.values(users).map(makeUser));
  await makePrompt({ slug: slugs.free, access: "free", body: `free-body-${run}`, publish: true });
  const paid = await makePrompt({
    slug: slugs.paid,
    access: "paid",
    body: SECRET,
    publish: true,
    variant: { model: "GPT-5", body: VARIANT_SECRET },
  });
  await makePrompt({ slug: slugs.draft, access: "free", body: `draft-body-${run}`, publish: false });
  await makePrompt({ slug: slugs.long, access: "free", body: LONG_BODY, publish: true });

  // A verified purchase for the buyer, through the same path the payment webhook takes.
  paidOrderId = (await buyForTest(db, { buyerId: users.buyer, ...paid })).orderId;
});

after(async () => {
  await deletePurchasesForTest(db, promptIds);
  await db.prompt.deleteMany({ where: { id: { in: promptIds } } });
  await db.user.deleteMany({ where: { id: { in: Object.values(users) } } });
  await db.$disconnect();
});

describe("prompt details against the database", () => {
  it("returns free prompt text to any signed-in viewer", async () => {
    const detail = await getPromptDetail(slugs.free, users.visitor);
    assert.ok(detail);
    assert.equal(detail.locked, false);
    const [main] = detail.versions;
    assert.equal(main?.locked === false && main.text, `free-body-${run}`);
    assert.equal(main?.examples[0]?.kind, "website");
    assert.equal(main?.examples[0]?.visitUrl, "https://example.com/");
  });

  it("shows a visitor without an account only the first half of a free prompt", async () => {
    const detail = await getPromptDetail(slugs.long, null);
    assert.ok(detail);
    assert.equal(detail.guest, true);
    assert.equal(detail.locked, true);
    const [main] = detail.versions;
    assert.equal(main?.locked, true);
    assert.equal((main as { text?: string }).text, undefined);
    const shown = main?.preview?.shown ?? "";
    assert.ok(shown.startsWith("Line 1:"));
    assert.ok(shown.length > 0 && shown.length <= LONG_BODY.length / 2);
    const json = JSON.stringify(detail);
    assert.ok(!json.includes(TAIL), "the end of the prompt leaked");
    assert.ok(!json.includes("Line 20:"), "the second half leaked");
    assert.equal(detail.viewer.canReport, false);
    // An account reads all of it.
    const full = await getPromptDetail(slugs.long, users.visitor);
    assert.equal(full?.guest, false);
    assert.ok(JSON.stringify(full).includes(TAIL));
  });

  it("gives a visitor without an account no preview of a paid prompt", async () => {
    const detail = await getPromptDetail(slugs.paid, null);
    assert.equal(detail?.guest, false);
    assert.ok(detail?.versions.every((version) => version.locked && version.preview === undefined));
  });

  it("never returns paid prompt text to a viewer without an entitlement", async () => {
    for (const viewer of [users.visitor, null]) {
      const detail = await getPromptDetail(slugs.paid, viewer);
      assert.ok(detail);
      const json = JSON.stringify(detail);
      assert.ok(!json.includes(SECRET), "main body leaked");
      assert.ok(!json.includes(VARIANT_SECRET), "variant body leaked");
      assert.equal(detail.locked, true);
      assert.equal(detail.versions.length, 2);
      assert.ok(detail.versions.every((version) => version.locked));
      assert.equal(detail.lockedPreview, "A teaser anyone may read.");
    }
  });

  it("unlocks every model version for the owner and for an entitled buyer", async () => {
    for (const viewer of [users.owner, users.buyer]) {
      const detail = await getPromptDetail(slugs.paid, viewer);
      assert.ok(detail);
      assert.equal(detail.locked, false);
      const texts = detail.versions.map((version) => (version.locked ? null : version.text));
      assert.deepEqual(texts, [SECRET, VARIANT_SECRET]);
      assert.equal(detail.versions[1]?.examples[0]?.output, "Variant output.");
    }
  });

  it("keeps the buyer's access after the owner unlists it, and nobody else's", async () => {
    const paidId = (await db.prompt.findUniqueOrThrow({ where: { slug: slugs.paid } })).id;
    await db.prompt.update({ where: { id: paidId }, data: { status: "archived", archivedAt: new Date() } });
    try {
      const bought = await getPromptDetail(slugs.paid, users.buyer);
      assert.equal(bought?.locked, false);
      assert.ok(JSON.stringify(bought).includes(SECRET));
      assert.equal(await getPromptDetail(slugs.paid, users.visitor), null);
      assert.equal(await getPromptDetail(slugs.paid, null), null);
    } finally {
      await db.prompt.update({ where: { id: paidId }, data: { status: "published", archivedAt: null } });
    }
  });

  it("locks the prompt again once the entitlement is revoked", async () => {
    await db.$transaction((tx) => revokeEntitlementForOrder(tx, { orderId: paidOrderId, reason: "chargeback" }));
    const detail = await getPromptDetail(slugs.paid, users.buyer);
    assert.equal(detail?.locked, true);
    assert.ok(!JSON.stringify(detail).includes(SECRET));
  });

  it("shows a private draft to its owner only", async () => {
    const own = await getPromptDetail(slugs.draft, users.owner);
    assert.equal(own?.status, "draft");
    assert.equal(own?.locked, false);
    assert.equal(await getPromptDetail(slugs.draft, users.visitor), null);
    assert.equal(await getPromptDetail(slugs.draft, null), null);
  });

  it("returns null for an unknown slug", async () => {
    assert.equal(await getPromptDetail(`missing-${run}`, users.owner), null);
  });

  // A prompt has at most one open version, so each scratch version gets its own draft prompt.
  const scratchRevision = async (title: string) => {
    const prompt = await db.prompt.create({
      data: { slug: `zz-detail-scratch-${run}-${randomUUID().slice(0, 6)}`, ownerId: users.owner },
    });
    promptIds.push(prompt.id);
    return db.promptRevision.create({ data: { promptId: prompt.id, version: 1, title } });
  };

  it("never lets a variant or its body move to another parent", async () => {
    const [a, b] = await Promise.all(["Move check", "Move check"].map(scratchRevision));
    const variant = await db.promptVariant.create({
      data: { revisionId: a!.id, modelName: "GPT-5", body: { create: { body: "Text" } } },
    });
    const other = await db.promptVariant.create({ data: { revisionId: a!.id, modelName: "Gemini" } });
    await assert.rejects(
      db.promptVariant.update({ where: { id: variant.id }, data: { revisionId: b!.id } }),
    );
    await assert.rejects(
      db.promptVariantBody.update({ where: { variantId: variant.id }, data: { variantId: other.id } }),
    );
    // Ordinary edits under an editing revision still work.
    await db.promptVariant.update({ where: { id: variant.id }, data: { modelName: "GPT-5 mini" } });
    await db.promptVariantBody.update({ where: { variantId: variant.id }, data: { body: "Edited" } });
  });

  it("rejects a non-https output link in the database itself", async () => {
    const revision = await scratchRevision("Link check");
    await assert.rejects(
      db.example.create({
        data: { revisionId: revision.id, output: "x", outputUrl: "javascript:alert(1)" },
      }),
    );
  });
});
