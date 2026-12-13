// Needs a migrated database seeded with: npm run db:seed -- --samples --owner=<email>
// Creates a throwaway user, hub and tags, and removes them when it finishes.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ quiet: true });
process.env.SHOW_SAMPLE_CONTENT = "true";

const { db } = await import("@/lib/db");
const { getHub, getPublicTag, getPublicTags, listPublicPrompts, listPublicTags } =
  await import("@/lib/server/discovery");
const { createDraft, getOwnDraft } = await import("@/lib/server/drafts");
const { parseDraft } = await import("@/lib/drafts/validation");
const { parseBrowseParams } = await import("@/lib/discovery/query");
const { normaliseTag } = await import("@/lib/drafts/text");

const run = randomBytes(4).toString("hex");
const owner = `zz-test-taxonomy-${run}`;
const prefix = `zz-tax-${run}`;
const hubSlug = `zz-hub-${run}`;
// A Devanagari name, and a tag row that squats on its hashed slug with another name.
// Devanagari digits keep the name free of Latin letters, so it gets a hashed slug.
const devanagari = [...run].map((char) => String.fromCodePoint(0x966 + (parseInt(char, 16) % 10))).join("");
const hindiName = `गणित ${devanagari}`;
const hindiSlug = normaliseTag(hindiName)!.slug;
assert.match(hindiSlug, /^u-[0-9a-f]{8}$/);

const draft = (input: Record<string, unknown>) => {
  const result = parseDraft({ title: `Taxonomy test ${run}`, ...input });
  assert.ok(result.ok, JSON.stringify(!result.ok && result.errors));
  return result.values;
};
const status = (promise: Promise<unknown>) =>
  promise.then(() => 0, (error: { status?: number }) => error.status ?? -1);
/** The Postgres error code a failed raw statement reports. */
const sqlState = (promise: Promise<unknown>) =>
  promise.then(
    () => "ok",
    (error: { meta?: { code?: string; driverAdapterError?: { cause?: { originalCode?: string } } } ; code?: string }) =>
      error.meta?.driverAdapterError?.cause?.originalCode ?? error.meta?.code ?? error.code ?? "unknown",
  );

before(async () => {
  await db.$executeRaw`INSERT INTO "user" (id, name, email, email_verified) VALUES (${owner}, ${owner}, ${owner + "@example.invalid"}, true)`;
  await db.hub.create({ data: { slug: hubSlug, name: `Zz test hub ${run}`, sortOrder: 9999 } });
});

after(async () => {
  await db.prompt.deleteMany({ where: { ownerId: owner } });
  await db.hub.deleteMany({ where: { slug: hubSlug } });
  await db.tag.deleteMany({
    where: { OR: [{ slug: { startsWith: prefix } }, { slug: hindiSlug }], revisions: { none: {} } },
  });
  await db.$executeRaw`DELETE FROM "user" WHERE id = ${owner}`;
  await db.$disconnect();
});

describe("public tags", () => {
  it("lists tags used by published prompts, most used first", async () => {
    const tags = await listPublicTags();
    assert.ok(tags.length > 0);
    for (let i = 1; i < tags.length; i++) {
      assert.ok(tags[i - 1]!.promptCount >= tags[i]!.promptCount);
    }
    assert.ok(tags.some((tag) => tag.aiTool) && tags.some((tag) => !tag.aiTool));
    assert.equal((await listPublicTags({ limit: 2 })).length, 2);
    assert.ok((await listPublicTags({ limit: 10_000 })).length <= 200);
  });

  it("counts a hub's tags within that hub only", async () => {
    const inHub = await listPublicTags({ hub: "students" });
    const all = new Map((await listPublicTags()).map((tag) => [tag.slug, tag.promptCount]));
    assert.ok(inHub.length > 0);
    for (const tag of inHub) assert.ok(tag.promptCount <= (all.get(tag.slug) ?? 0));
  });

  it("never shows a tag that only a draft uses", async () => {
    await createDraft(owner, draft({ tags: [`${prefix}-secret`] }));
    const secret = `${prefix}-secret`;
    assert.ok(await db.tag.findUnique({ where: { slug: secret } }));
    assert.equal(await getPublicTag(secret), null);
    assert.deepEqual(await getPublicTags([secret]), []);
    assert.ok(!(await listPublicTags()).some((tag) => tag.slug === secret));
    assert.equal((await listPublicPrompts(parseBrowseParams({ tag: secret }))).total, 0);
  });

  it("requires every chosen tag", async () => {
    const page = await listPublicPrompts(parseBrowseParams({}), 100);
    const card = page.prompts.find((prompt) => prompt.tags.length >= 2);
    assert.ok(card, "the sample data has a prompt with two tags");
    const [a, b] = card.tags;
    const both = await listPublicPrompts(parseBrowseParams({ tag: [a!.slug, b!.slug] }), 100);
    assert.ok(both.prompts.some((prompt) => prompt.id === card.id));
    for (const prompt of both.prompts) {
      const slugs = prompt.tags.map((tag) => tag.slug);
      assert.ok(slugs.includes(a!.slug) && slugs.includes(b!.slug));
    }
    const one = await listPublicPrompts(parseBrowseParams({ tag: a!.slug }), 100);
    assert.ok(one.total >= both.total);
  });
});

describe("hidden hubs", () => {
  it("drops a hidden hub from pages and the editor", async () => {
    const created = await createDraft(owner, draft({ hub: hubSlug }));
    assert.equal(created.fields.hub, hubSlug);
    assert.ok(await getHub(hubSlug));

    await db.hub.update({ where: { slug: hubSlug }, data: { isActive: false } });
    assert.equal(await getHub(hubSlug), null);
    assert.equal((await getOwnDraft(owner, created.id)).fields.hub, "");
    assert.equal((await listPublicPrompts(parseBrowseParams({ hub: hubSlug }))).total, 0);
  });
});

describe("database rules for the admin website", () => {
  it("refuses to change a slug", async () => {
    assert.equal(await sqlState(db.$executeRaw`UPDATE hub SET slug = ${hubSlug + "-x"} WHERE slug = ${hubSlug}`), "23514");
    const tag = await db.tag.findFirstOrThrow({ select: { slug: true } });
    assert.equal(await sqlState(db.$executeRaw`UPDATE tag SET slug = ${prefix + "-moved"} WHERE slug = ${tag.slug}`), "23514");
  });

  it("refuses hub names that differ only by case, or are untrimmed", async () => {
    const name = `ZZ TEST HUB ${run}`;
    assert.equal(await sqlState(db.$executeRaw`INSERT INTO hub (id, slug, name, updated_at) VALUES (gen_random_uuid(), ${hubSlug + "-2"}, ${name}, now())`), "23505");
    assert.equal(await sqlState(db.$executeRaw`INSERT INTO hub (id, slug, name, updated_at) VALUES (gen_random_uuid(), ${hubSlug + "-3"}, ${" padded"}, now())`), "23514");
  });

  it("refuses to delete a hub or tag a revision uses", async () => {
    assert.equal(await sqlState(db.$executeRaw`DELETE FROM hub WHERE slug = ${hubSlug}`), "23001");
    const used = `${prefix}-secret`;
    assert.match(await sqlState(db.$executeRaw`DELETE FROM tag WHERE slug = ${used}`), /^2300[13]$/);
  });

  it("refuses a non-Latin tag whose hashed slug another name already holds", async () => {
    await db.tag.create({ data: { slug: hindiSlug, name: `विज्ञान ${devanagari}` } });
    assert.equal(await status(createDraft(owner, draft({ tags: [hindiName] }))), 400);
  });
});
