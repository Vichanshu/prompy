// Runs against a migrated database (npm run db:migrate:deploy). Creates throwaway
// users and prompts, and removes everything it made when it finishes.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ quiet: true });

const { db } = await import("@/lib/db");
const { getPromptDetail } = await import("@/lib/server/prompt-detail");

const run = randomUUID().slice(0, 8);
const SECRET = `paid-body-${run}`;
const VARIANT_SECRET = `paid-variant-body-${run}`;
const users = { owner: `owner-${run}`, buyer: `buyer-${run}`, visitor: `visitor-${run}` };
const slugs = { free: `free-${run}`, paid: `paid-${run}`, draft: `draft-${run}` };
const promptIds: string[] = [];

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
    const now = new Date();
    await db.promptRevision.update({
      where: { id: revision.id },
      data: { state: "approved", submittedAt: now, approvedAt: now },
    });
    await db.prompt.update({
      where: { id: prompt.id },
      data: { visibility: "public", status: "published", publishedRevisionId: revision.id, publishedAt: now },
    });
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

  // A real paid order and entitlement for the buyer (the trigger requires both).
  const order = await db.purchaseOrder.create({
    data: {
      buyerId: users.buyer,
      promptId: paid.promptId,
      revisionId: paid.revisionId,
      amountMinor: 49900,
      currency: "INR",
      status: "paid",
      paidAt: new Date(),
    },
  });
  await db.entitlement.create({
    data: { buyerId: users.buyer, promptId: paid.promptId, revisionId: paid.revisionId, orderId: order.id },
  });
});

after(async () => {
  await db.entitlement.deleteMany({ where: { promptId: { in: promptIds } } });
  await db.purchaseOrder.deleteMany({ where: { promptId: { in: promptIds } } });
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

  it("locks the prompt again once the entitlement is revoked", async () => {
    await db.entitlement.updateMany({
      where: { buyerId: users.buyer },
      data: { status: "revoked", revokedAt: new Date(), revokeReason: "test refund" },
    });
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

  it("never lets a variant or its body move to another parent", async () => {
    const [a, b] = await Promise.all(
      [97, 98].map((version) =>
        db.promptRevision.create({ data: { promptId: promptIds[0]!, version, title: "Move check" } }),
      ),
    );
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
    const revision = await db.promptRevision.create({
      data: { promptId: promptIds[0]!, version: 99, title: "Link check" },
    });
    await assert.rejects(
      db.example.create({
        data: { revisionId: revision.id, output: "x", outputUrl: "javascript:alert(1)" },
      }),
    );
  });
});
