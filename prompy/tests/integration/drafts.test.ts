// Needs a migrated, seeded database. Creates two throwaway users and removes
// everything it made when it finishes.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ quiet: true });
process.env.SHOW_SAMPLE_CONTENT = "true";

const { db } = await import("@/lib/db");
const { createDraft, getOwnDraft, listEditorOptions, listOwnDrafts, updateDraft } = await import("@/lib/server/drafts");
const { searchPublicPrompts } = await import("@/lib/server/search/hybrid");
// Keyword search only: visibility checks must not depend on Cloudflare keys
// in .env.local or on the network.
(await import("@/lib/server/search/provider")).useEmbeddingClient(null);
const publicSearch = (q: string) =>
  searchPublicPrompts(parseBrowseParams(new URLSearchParams({ q })), { userId: `search-${q}` }, { showSamples: true });
const { parseDraft } = await import("@/lib/drafts/validation");
const { parseBrowseParams } = await import("@/lib/discovery/query");
const { setTestSetting } = await import("../support/settings");

const run = randomBytes(4).toString("hex");
const owner = `zz-test-owner-${run}`;
const other = `zz-test-other-${run}`;
const tagPrefix = `zz-test-${run}`;

const draft = (input: Record<string, unknown>, allowPreservedMedia = false) => {
  const result = parseDraft({ title: `Test prompt ${run}`, ...input }, { allowPreservedMedia });
  assert.ok(result.ok, JSON.stringify(!result.ok && result.errors));
  return result.values;
};
const status = (promise: Promise<unknown>) =>
  promise.then(() => 0, (error: { status?: number }) => error.status ?? -1);

let restorePaid: () => Promise<void> = async () => {};
before(async () => {
  // These tests are about other rules; the paid-listing limit has its own (paid-eligibility.test.ts).
  restorePaid = await setTestSetting(db, "paid_min_prompts", 0);
  for (const id of [owner, other]) {
    await db.$executeRaw`INSERT INTO "user" (id, name, email, email_verified) VALUES (${id}, ${id}, ${id + "@example.invalid"}, true)`;
  }
});

after(async () => {
  await restorePaid();
  await db.prompt.deleteMany({ where: { ownerId: { in: [owner, other] } } });
  await db.tag.deleteMany({ where: { OR: [{ slug: { startsWith: tagPrefix } }, { name: "गणित", revisions: { none: {} } }] } });
  await db.$executeRaw`DELETE FROM "user" WHERE id IN (${owner}, ${other})`;
  await db.$disconnect();
});


describe("drafts against the database", () => {
  let id = "";

  it("round-trips image and demo-only examples and preserves metadata on legacy saves", async () => {
    const media = {
      exampleImageUrl: "https://images.example/screenshot.webp",
      exampleUrl: "https://example.com/demo",
      exampleKind: "image",
    };
    const made = await createDraft(owner, draft(media));
    assert.equal(made.fields.exampleOutput, "");
    assert.equal(made.fields.exampleImageUrl, media.exampleImageUrl);
    assert.equal(made.fields.exampleUrl, media.exampleUrl);
    assert.equal(made.fields.exampleKind, media.exampleKind);
    const example = await db.example.findFirstOrThrow({ where: { revisionId: made.workflow.revisionId } });
    await db.example.update({ where: { id: example.id }, data: { generatedOn: new Date("2026-01-01"), sampleInputLabel: "Existing label" } });
    await db.example.create({ data: { revisionId: made.workflow.revisionId, position: 5, output: "A separate example" } });

    const saved = await updateDraft(owner, made.id, draft({ exampleOutput: "Caption from an older editor" }));
    assert.equal(saved.fields.exampleImageUrl, media.exampleImageUrl);
    assert.equal(saved.fields.exampleUrl, media.exampleUrl);
    assert.equal(saved.fields.exampleKind, media.exampleKind);
    const kept = await db.example.findUniqueOrThrow({ where: { id: example.id } });
    assert.equal(kept.sampleInputLabel, "Existing label");
    assert.equal(kept.generatedOn?.toISOString(), "2026-01-01T00:00:00.000Z");

    const cleared = await updateDraft(owner, made.id, draft({ exampleOutput: "Text remains", exampleImageUrl: "", exampleUrl: "", exampleKind: "" }));
    assert.equal(cleared.fields.exampleImageUrl, "");
    assert.equal(cleared.fields.exampleUrl, "");
    assert.equal(cleared.fields.exampleKind, "");
    const empty = draft({ exampleId: example.id, exampleOutput: "", exampleImageUrl: "", exampleUrl: "", exampleKind: "" });
    const removed = await updateDraft(owner, made.id, empty);
    assert.equal(removed.fields.exampleId, "");
    assert.equal(removed.fields.exampleOutput, "");
    await updateDraft(owner, made.id, { ...empty, title: "Unrelated edit" });
    await updateDraft(owner, made.id, { ...empty, exampleId: "", title: "Another edit" });
    assert.equal(await db.example.findUnique({ where: { id: example.id } }), null);
    assert.equal(await db.example.count({ where: { revisionId: made.workflow.revisionId } }), 1, "other examples survive");
    // This test is independent of the shared draft used below.
    await db.prompt.delete({ where: { id: made.id } });
  });

  it("validates legacy image-only and link-only saves against stored media", async () => {
    for (const key of ["exampleImageUrl", "exampleUrl"]) {
      const made = await createDraft(owner, draft({ [key]: "https://example.com/output", exampleInput: "Notes", exampleModel: "Model" }));
      const legacy = draft({ exampleInput: "Changed input", exampleModel: "Model" }, true);
      const saved = await updateDraft(owner, made.id, legacy);
      assert.equal(saved.fields[key as "exampleImageUrl" | "exampleUrl"], "https://example.com/output");
      await db.prompt.delete({ where: { id: made.id } });
    }
    const empty = await createDraft(owner, draft({}));
    assert.equal(await status(updateDraft(owner, empty.id, draft({ exampleInput: "Orphan input" }, true))), 400);
    await db.prompt.delete({ where: { id: empty.id } });
  });

  it("creates a private draft and reads every field back", async () => {
    const created = await createDraft(owner, draft({
      summary: "A short description",
      hub: "students",
      language: "hi",
      body: "Summarise {topic} for {audience}.",
      tags: [`${tagPrefix}-alpha`, `${tagPrefix} beta`],
      aiTools: [`${tagPrefix}-tool`],
      usageInstructions: "Replace the braces.",
      attribution: "Original idea",
      exampleInput: "Synthetic notes",
      exampleOutput: "A summary",
      exampleModel: "Some model",
      access: "paid",
      price: "499",
    }));
    id = created.id;
    assert.match(created.slug, /^test-prompt-[a-z0-9-]+-[0-9a-f]{6}$/);
    assert.equal(created.fields.hub, "students");
    assert.equal(created.fields.language, "hi");
    assert.equal(created.fields.body, "Summarise {topic} for {audience}.");
    assert.equal(created.fields.access, "paid");
    assert.equal(created.fields.price, "499");
    assert.deepEqual(created.fields.tags, [`${tagPrefix} beta`, `${tagPrefix}-alpha`].sort((a, b) => a.localeCompare(b)));
    assert.deepEqual(created.fields.aiTools, [`${tagPrefix}-tool`]);
    assert.equal(created.fields.exampleOutput, "A summary");

    const row = await db.prompt.findUniqueOrThrow({ where: { id } });
    assert.equal(row.visibility, "private");
    assert.equal(row.status, "draft");
    assert.equal(row.priceMinor, 49900);
    assert.equal(row.currency, "INR");
    const revision = await db.promptRevision.findFirstOrThrow({ where: { promptId: id } });
    assert.equal(revision.state, "editing");
    assert.deepEqual(revision.placeholders, [
      { key: "topic", label: "topic" },
      { key: "audience", label: "audience" },
    ]);
    assert.ok(revision.contentHash);
  });

  it("updates in place: switching to free clears the price, and an empty body is removed", async () => {
    const updated = await updateDraft(owner, id, draft({ body: "", access: "free", exampleOutput: "", tags: [] }));
    assert.equal(updated.fields.access, "free");
    assert.equal(updated.fields.price, "");
    assert.equal(updated.fields.body, "");
    assert.equal(updated.fields.exampleOutput, "");
    assert.deepEqual(updated.fields.tags, []);
    const row = await db.prompt.findUniqueOrThrow({ where: { id } });
    assert.equal(row.priceMinor, null);
    assert.equal(row.currency, null);
    assert.equal(await db.promptRevision.count({ where: { promptId: id } }), 1);
    assert.equal(await db.promptRevisionBody.count({ where: { revision: { promptId: id } } }), 0);
  });

  it("hides the draft from everyone else, including reads and writes", async () => {
    assert.equal(await status(getOwnDraft(other, id)), 404);
    assert.equal(await status(updateDraft(other, id, draft({ title: "Hijacked" }))), 404);
    assert.equal(await status(getOwnDraft(owner, "not-a-uuid")), 404);
    assert.equal((await getOwnDraft(owner, id)).fields.title, `Test prompt ${run}`);
    assert.deepEqual(await listOwnDrafts(other), []);
    const mine = await listOwnDrafts(owner);
    assert.deepEqual(mine.map((item) => item.id), [id]);
    assert.ok(!("body" in mine[0]!));
  });

  it("never shows a draft in public listings", async () => {
    await updateDraft(owner, id, draft({ body: "SECRET-BODY-" + run, access: "paid", price: "10" }));
    const page = await publicSearch(run);
    assert.equal(page.total, 0);
    assert.ok(!JSON.stringify(page).includes("SECRET-BODY"));
  });

  it("rejects an unknown hub and a frozen revision", async () => {
    assert.equal(await status(updateDraft(owner, id, draft({ hub: "no-such-hub" }))), 400);
    await db.$executeRaw`UPDATE prompt_revision SET state = 'submitted', submitted_at = now() WHERE prompt_id = ${id}::uuid`;
    assert.equal(await status(updateDraft(owner, id, draft({ title: "Edited after submit" }))), 409);
  });

  it("offers other people's tags only once they are public, never their private ones", async () => {
    const secret = `${tagPrefix}-private-orchid`;
    await createDraft(other, draft({ title: `Other ${run}`, tags: [secret] }));
    const mine = await listEditorOptions(owner);
    const theirs = await listEditorOptions(other);
    assert.ok(!mine.topics.includes(secret), "owner must not see another user's draft tag");
    assert.ok(theirs.topics.includes(secret), "the author sees their own tag");
    assert.ok(mine.topics.length > 0 || mine.aiTools.length > 0, "public tags are still offered");
  });

  it("will not reuse a tag name as both a topic and an AI tool", async () => {
    const name = `${tagPrefix}-kindclash`;
    const first = await createDraft(owner, draft({ title: `Kind ${run}`, aiTools: [name] }));
    assert.equal(await status(createDraft(owner, draft({ title: `Kind two ${run}`, tags: [name] }))), 400);
    assert.deepEqual((await getOwnDraft(owner, first.id)).fields.aiTools, [name]);
  });

  it("keeps non-Latin tags", async () => {
    const created = await createDraft(owner, draft({ title: `Hindi ${run}`, tags: ["गणित"] }));
    assert.deepEqual(created.fields.tags, ["गणित"]);
  });

  it("never lets concurrent creates pass the quota", async () => {
    const racer = `zz-test-racer-${run}`;
    await db.$executeRaw`INSERT INTO "user" (id, name, email, email_verified) VALUES (${racer}, ${racer}, ${racer + "@example.invalid"}, true)`;
    try {
      const results = await Promise.all(
        Array.from({ length: 6 }, (_, i) => status(createDraft(racer, draft({ title: `Race ${i} ${run}` }), 3))),
      );
      assert.equal(results.filter((code) => code === 0).length, 3);
      assert.equal(results.filter((code) => code === 409).length, 3);
      assert.equal(await db.prompt.count({ where: { ownerId: racer } }), 3);
    } finally {
      await db.prompt.deleteMany({ where: { ownerId: racer } });
      await db.$executeRaw`DELETE FROM "user" WHERE id = ${racer}`;
    }
  });

  it("returns all drafts up to the account limit, not just the first 50", async () => {
    const many = `zz-test-many-${run}`;
    await db.$executeRaw`INSERT INTO "user" (id, name, email, email_verified) VALUES (${many}, ${many}, ${many + "@example.invalid"}, true)`;
    try {
      for (let i = 0; i < 55; i++) {
        await db.$executeRaw`INSERT INTO prompt (id, slug, owner_id, updated_at) VALUES (gen_random_uuid(), ${`zz-test-many-${run}-${i}`}, ${many}, now())`;
      }
      assert.equal((await listOwnDrafts(many)).length, 55);
    } finally {
      await db.prompt.deleteMany({ where: { ownerId: many } });
      await db.$executeRaw`DELETE FROM "user" WHERE id = ${many}`;
    }
  });
});
