// Needs a migrated database (use a test branch, never production). Creates
// throwaway users and removes everything it made when it finishes.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ quiet: true });
process.env.SHOW_SAMPLE_CONTENT = "true";

const { db } = await import("@/lib/db");
const { createDraft, getOwnDraft, updateDraft } = await import("@/lib/server/drafts");
const { countLibrary, countStages, deletePrompt, listLibrary, listTopPublished, setVisibility } = await import(
  "@/lib/server/library"
);
const { searchPublicPrompts } = await import("@/lib/server/search/hybrid");
// Keyword search only: visibility checks must not depend on Cloudflare keys
// in .env.local or on the network.
(await import("@/lib/server/search/provider")).useEmbeddingClient(null);
const publicSearch = (q: string) =>
  searchPublicPrompts(parseBrowseParams(new URLSearchParams({ q })), { userId: `search-${q}` }, { showSamples: true });
const { parseDraft } = await import("@/lib/drafts/validation");
const { parseBrowseParams } = await import("@/lib/discovery/query");
const { decodeCursor } = await import("@/lib/library/query");

const run = randomBytes(4).toString("hex");
const owner = `zz-lib-owner-${run}`;
const other = `zz-lib-other-${run}`;

const draft = (input: Record<string, unknown>) => {
  const result = parseDraft({ title: `Library ${run}`, ...input });
  assert.ok(result.ok, JSON.stringify(!result.ok && result.errors));
  return result.values;
};
const status = (promise: Promise<unknown>) =>
  promise.then(() => 0, (error: { status?: number }) => error.status ?? -1);
const complete = { summary: "Does a thing", body: "Do the thing with {input}.", hub: "students" };
const ids = async (who: string, scope: "private" | "drafts" | "published", limit = 50) =>
  (await listLibrary(who, scope, limit, null)).items.map((item) => item.id);

before(async () => {
  for (const id of [owner, other]) {
    await db.$executeRaw`INSERT INTO "user" (id, name, email, email_verified) VALUES (${id}, ${id}, ${id + "@example.invalid"}, true)`;
  }
});

after(async () => {
  await db.prompt.deleteMany({ where: { ownerId: { in: [owner, other] } } });
  await db.$executeRaw`DELETE FROM "user" WHERE id IN (${owner}, ${other})`;
  await db.$disconnect();
});

describe("private library against the database", () => {
  let incomplete = "";
  let ready = "";

  before(async () => {
    incomplete = (await createDraft(owner, draft({ title: `Incomplete ${run}` }))).id;
    ready = (await createDraft(owner, draft({ title: `Complete ${run}`, ...complete }))).id;
  });

  it("lists only the owner's prompts, in the right scope, without prompt text", async () => {
    assert.deepEqual((await ids(owner, "private")).sort(), [incomplete, ready].sort());
    assert.deepEqual(await ids(other, "private"), []);
    assert.deepEqual(await ids(owner, "drafts"), []);
    const page = await listLibrary(owner, "private", 50, null);
    assert.ok(!JSON.stringify(page).includes("Do the thing"));
    const byId = new Map(page.items.map((item) => [item.id, item]));
    assert.deepEqual(byId.get(incomplete)!.missing, ["summary", "body", "hub"]);
    assert.deepEqual(byId.get(ready)!.missing, []);
    assert.deepEqual(await countLibrary(owner), { private: 2, drafts: 0, published: 0 });
    assert.deepEqual(await countLibrary(other), { private: 0, drafts: 0, published: 0 });
  });

  it("pages by keyset without repeating or skipping rows", async () => {
    const first = await listLibrary(owner, "private", 1, null);
    assert.equal(first.items.length, 1);
    assert.ok(first.nextCursor);
    const second = await listLibrary(owner, "private", 1, decodeCursor(first.nextCursor) ?? null);
    assert.equal(second.items.length, 1);
    assert.notEqual(second.items[0]!.id, first.items[0]!.id);
    assert.equal(second.nextCursor, null);
  });

  it("will not mark an incomplete prompt ready, and says what is missing", async () => {
    assert.deepEqual(await setVisibility(owner, incomplete, "public"), { ok: false, missing: ["summary", "body", "hub"] });
    const row = await db.prompt.findUniqueOrThrow({ where: { id: incomplete } });
    assert.equal(row.visibility, "private");
  });

  it("moves a complete prompt to ready and back, and keeps it out of public listings", async () => {
    assert.deepEqual(await setVisibility(owner, ready, "public"), { ok: true });
    const row = await db.prompt.findUniqueOrThrow({ where: { id: ready } });
    assert.equal(row.visibility, "public");
    assert.equal(row.status, "draft");
    assert.equal(row.publishedRevisionId, null);
    assert.deepEqual(await ids(owner, "drafts"), [ready]);
    assert.ok(!(await ids(owner, "private")).includes(ready));
    const found = await publicSearch(run);
    assert.equal(found.total, 0);
    // The owner can still edit it, and a no-op change is accepted.
    assert.equal((await updateDraft(owner, ready, draft({ title: `Renamed ${run}`, ...complete }))).fields.title, `Renamed ${run}`);
    assert.deepEqual(await setVisibility(owner, ready, "public"), { ok: true });
    assert.deepEqual(await setVisibility(owner, ready, "private"), { ok: true });
    assert.equal((await db.prompt.findUniqueOrThrow({ where: { id: ready } })).visibility, "private");
  });

  it("refuses to change a prompt that is not a draft", async () => {
    await db.$executeRaw`UPDATE prompt SET status = 'archived', visibility = 'private' WHERE id = ${ready}::uuid`;
    assert.equal(await status(setVisibility(owner, ready, "public")), 409);
    await db.$executeRaw`UPDATE prompt SET status = 'draft' WHERE id = ${ready}::uuid`;
  });

  it("puts every status in exactly one list, with the right actions", async () => {
    const stage = async (status: string, visibility: string) => {
      await db.$executeRaw`UPDATE prompt SET status = ${status}::publication_status, visibility = ${visibility}::visibility WHERE id = ${ready}::uuid`;
      const lists = await Promise.all((["private", "drafts", "published"] as const).map((scope) => listLibrary(owner, scope, 50, null)));
      const found = lists.flatMap((page, index) =>
        page.items.filter((item) => item.id === ready).map((item) => ({ scope: index, item })),
      );
      assert.equal(found.length, 1, `${status}/${visibility} appears once`);
      return { scope: (["private", "drafts", "published"] as const)[found[0]!.scope], item: found[0]!.item };
    };
    const inReview = await stage("submitted", "public");
    assert.equal(inReview.scope, "drafts");
    assert.equal(inReview.item.stage, "in_review");
    // Its title still shows although no revision is editable while in review.
    assert.equal(inReview.item.title, `Renamed ${run}`);
    assert.equal(inReview.item.editable, false);
    assert.equal(inReview.item.deletable, false);
    const sentBack = await stage("changes_requested", "public");
    assert.equal(sentBack.scope, "drafts");
    assert.equal(sentBack.item.deletable, true);
    assert.equal((await stage("rejected", "public")).item.stage, "not_approved");
    assert.equal((await stage("archived", "private")).scope, "published");
    const counts = await countStages(owner);
    assert.equal(counts.archived, 1);
    assert.equal(counts.private, 1);
    assert.deepEqual(await countLibrary(owner), { private: 1, drafts: 0, published: 1 });
    await db.$executeRaw`UPDATE prompt SET status = 'draft', visibility = 'private' WHERE id = ${ready}::uuid`;
  });
});

describe("another user can do nothing with someone else's prompt", () => {
  let id = "";
  before(async () => {
    id = (await createDraft(owner, draft({ title: `Guarded ${run}`, ...complete, body: "SECRET-" + run }))).id;
  });

  it("gets the same 404 as for a prompt that does not exist", async () => {
    const missing = "00000000-0000-7000-8000-000000000000";
    for (const target of [id, missing, "not-a-uuid", "' OR 1=1 --"]) {
      assert.equal(await status(getOwnDraft(other, target)), 404, `read ${target}`);
      assert.equal(await status(updateDraft(other, target, draft({ title: "Hijacked" }))), 404, `edit ${target}`);
      assert.equal(await status(deletePrompt(other, target)), 404, `delete ${target}`);
      assert.equal(await status(setVisibility(other, target, "public")), 404, `publish ${target}`);
    }
  });

  it("leaves the prompt exactly as it was", async () => {
    const row = await db.prompt.findUniqueOrThrow({ where: { id }, include: { revisions: { include: { body: true } } } });
    assert.equal(row.ownerId, owner);
    assert.equal(row.visibility, "private");
    assert.equal(row.revisions[0]!.title, `Guarded ${run}`);
    assert.equal(row.revisions[0]!.body?.body, "SECRET-" + run);
    assert.ok(!JSON.stringify(await listLibrary(other, "private", 50, null)).includes(run));
  });

  it("does not let a forged cursor read across owners", async () => {
    const forged = decodeCursor(Buffer.from(JSON.stringify(["2099-01-01T00:00:00.000Z", id])).toString("base64url"));
    assert.ok(forged);
    assert.deepEqual((await listLibrary(other, "private", 50, forged)).items, []);
  });
});

describe("deleting", () => {
  it("removes the prompt and everything under it, and a second delete is a 404", async () => {
    const made = await createDraft(owner, draft({ title: `Doomed ${run}`, ...complete, exampleOutput: "out", tags: [`zz-${run}`] }));
    await deletePrompt(owner, made.id);
    assert.equal(await db.prompt.count({ where: { id: made.id } }), 0);
    assert.equal(await db.promptRevision.count({ where: { promptId: made.id } }), 0);
    assert.equal(await db.promptRevisionBody.count({ where: { revision: { promptId: made.id } } }), 0);
    assert.equal(await db.example.count({ where: { revision: { promptId: made.id } } }), 0);
    assert.equal(await status(deletePrompt(owner, made.id)), 404);
    assert.equal(await status(getOwnDraft(owner, made.id)), 404);
    await db.tag.deleteMany({ where: { slug: { startsWith: `zz-${run}` }, revisions: { none: {} } } });
  });

  it("is refused once the prompt is published", async () => {
    const made = await createDraft(owner, draft({ title: `Live ${run}`, ...complete }));
    const revision = await db.promptRevision.findFirstOrThrow({ where: { promptId: made.id } });
    await db.$executeRaw`UPDATE prompt_revision SET state = 'approved', approved_at = now() WHERE id = ${revision.id}::uuid`;
    await db.$executeRaw`UPDATE prompt SET visibility = 'public', status = 'published', published_revision_id = ${revision.id}::uuid, published_at = now() WHERE id = ${made.id}::uuid`;
    assert.equal(await status(deletePrompt(owner, made.id)), 409);
    assert.equal(await db.prompt.count({ where: { id: made.id } }), 1);
    assert.deepEqual(await ids(owner, "published"), [made.id]);
    assert.equal(await status(setVisibility(owner, made.id, "private")), 409);
    const live = (await listLibrary(owner, "published", 5, null)).items[0]!;
    assert.equal(live.title, `Live ${run}`);
    assert.equal(live.stage, "published");
    assert.equal(live.editable, false);
    assert.equal(live.viewable, true);
    assert.deepEqual((await listTopPublished(owner, 4)).map((item) => item.id), [made.id]);
    assert.deepEqual(await listTopPublished(other, 4), []);
  });

  it("is refused when a purchase order exists, even for a draft", async () => {
    const made = await createDraft(owner, draft({ title: `Sold ${run}`, ...complete }));
    const revision = await db.promptRevision.findFirstOrThrow({ where: { promptId: made.id } });
    await db.$executeRaw`INSERT INTO purchase_order (id, buyer_id, prompt_id, revision_id, amount_minor, currency, updated_at) VALUES (gen_random_uuid(), ${other}, ${made.id}::uuid, ${revision.id}::uuid, 100, 'INR', now())`;
    assert.equal(await status(deletePrompt(owner, made.id)), 409);
    assert.equal(await db.prompt.count({ where: { id: made.id } }), 1);
    await db.$executeRaw`DELETE FROM purchase_order WHERE prompt_id = ${made.id}::uuid`;
  });

  it("leaves no half-written state when a delete races an edit", async () => {
    const made = await createDraft(owner, draft({ title: `Race ${run}`, ...complete }));
    const outcomes = await Promise.all([
      status(updateDraft(owner, made.id, draft({ title: `Race edited ${run}`, ...complete, exampleOutput: "x" }))),
      status(deletePrompt(owner, made.id)),
      status(updateDraft(owner, made.id, draft({ title: `Race again ${run}`, ...complete }))),
    ]);
    assert.ok(outcomes.every((code) => code === 0 || code === 404), JSON.stringify(outcomes));
    assert.equal(outcomes[1], 0);
    assert.equal(await db.prompt.count({ where: { id: made.id } }), 0);
    assert.equal(await db.promptRevision.count({ where: { promptId: made.id } }), 0);
  });

  it("lets only one of two simultaneous deletes succeed", async () => {
    const made = await createDraft(owner, draft({ title: `Twice ${run}`, ...complete }));
    const codes = (await Promise.all([status(deletePrompt(owner, made.id)), status(deletePrompt(owner, made.id))])).sort();
    assert.deepEqual(codes, [0, 404]);
  });
});
