/**
 * Curation (reviewer screen) against a Neon TEST branch (never production), using the same server
 * code the admin pages call: reading cards, saving edits, the three decisions, and publishing the
 * accepted prompts as real prompts.
 * Run: DATABASE_URL=<test branch> npm run test:db
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import pg from "pg";

process.env.ADMIN_AUTH_SECRET = "test-secret-".padEnd(48, "x");
process.env.ADMIN_URL = "http://localhost:3100";
process.env.ADMIN_DB_ENVIRONMENT = "test";

const url = process.env.DATABASE_URL;
if (!url || /ep-curly-mode/.test(url) || /ep-curly-mode/.test(process.env.FIXTURE_DATABASE_URL ?? "")) throw new Error("Set DATABASE_URL to a Neon TEST branch.");

const { db } = await import("@/lib/db");
const curation = await import("@/lib/server/curation");
const { curationErrorKey } = await import("@/lib/curation/rules");

const pool = new pg.Pool({ connectionString: process.env.FIXTURE_DATABASE_URL ?? url, max: 3 });
const tag = `cu${Date.now().toString(36)}`;
const U = { reviewer: `${tag}-rev`, admin: `${tag}-adm`, official: `${tag}-off`, plain: `${tag}-plain`, bannedOfficial: `${tag}-boff` };
const roleOf: Record<string, string> = { [U.reviewer]: "reviewer", [U.admin]: "admin" };
const SOURCE = `Test source ${tag}`;
let hubId = "";
let offHubId = "";
let n = 0;

/** A candidate, inserted the way the import script does, with unique text so hashes never collide. */
async function candidate(over: Record<string, unknown> = {}) {
  n += 1;
  const row = {
    title: `Cand ${n} ${tag}`, about: "A short description.", body: `You are a helpful {role} number ${n} ${tag}. Do the {task} carefully.`,
    example_input: "role: tutor", example_output: "Sure, here is the plan.", hub_id: hubId, credit: "By Someone", tags: [{ name: "Study", slug: `study-${tag}` }],
    ai_tools: [{ name: "ChatGPT", slug: `chatgpt-${tag}` }], license: "cc0-1.0", status: "pending", ...over,
  };
  const inserted = await pool.query(
    `INSERT INTO "curation_item" ("source_name", "source_url", "license", "credit", "title", "about", "body", "example_input", "example_output",
                                  "hub_id", "tags", "ai_tools", "status", "decided_at", "content_hash")
     VALUES ($1, 'https://example.com/source', $2, $12, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::jsonb, $11,
             CASE WHEN $11 = 'pending' THEN NULL ELSE now() END, "prompy_curation_hash"($5))
     RETURNING "id", "updated_at"`,
    [SOURCE, row.license, row.title, row.about, row.body, row.example_input, row.example_output, row.hub_id, JSON.stringify(row.tags), JSON.stringify(row.ai_tools), row.status, row.credit],
  );
  return { id: inserted.rows[0].id as string, updatedAt: inserted.rows[0].updated_at as Date, body: row.body as string, title: row.title as string };
}

const edits = (item: { id: string; updatedAt: Date }, over: Partial<Parameters<typeof curation.saveEdits>[0]> = {}) => ({
  actorId: U.reviewer, itemId: item.id, expected: item.updatedAt, title: "Edited title", about: "Edited about", text: `Edited body {name} ${tag} ${(n += 1)}`, exampleInput: "",
  exampleOutput: "Edited output", hubId: hubId, language: "en", bestModel: "Claude", usage: "Use it.", requirements: "", limitations: "", credit: "By Someone",
  tags: [{ name: "Study", slug: `study-${tag}` }], aiTools: [], ...over,
});

/** The reason a call fails, as a fixed key, or "" when it works. */
const refusal = (promise: Promise<unknown>) => promise.then(() => "", (error: unknown) => curationErrorKey(error) ?? String((error as Error).message));
const row = async (id: string) => (await pool.query(`SELECT * FROM "curation_item" WHERE "id" = $1`, [id])).rows[0];
const auditCount = async (action: string, target: string) =>
  (await pool.query(`SELECT count(*)::int AS n FROM "audit_log" WHERE "action" = $1 AND "target_id" = $2`, [action, target])).rows[0].n as number;

before(async () => {
  for (const id of Object.values(U)) {
    await pool.query(
      `INSERT INTO "user" ("id", "name", "email", "email_verified", "role", "banned", "created_at", "updated_at") VALUES ($1, $1, $2, true, $3, $4, now(), now())`,
      [id, `${id}@curation-test.invalid`, roleOf[id] ?? "user", id === U.bannedOfficial],
    );
  }
  for (const [index, id] of [U.official, U.bannedOfficial, U.plain].entries()) {
    await pool.query(
      `INSERT INTO "profile" ("user_id", "handle", "display_name", "is_official", "updated_at") VALUES ($1, $2, 'Library', $3, now())`,
      [id, `h${tag}${index}`, id !== U.plain],
    );
  }
  hubId = (await pool.query(`INSERT INTO "hub" ("id", "slug", "name", "updated_at") VALUES (uuidv7(), $1, $2, now()) RETURNING "id"`, [`hub-${tag}`, `Hub ${tag}`])).rows[0].id;
  offHubId = (await pool.query(`INSERT INTO "hub" ("id", "slug", "name", "is_active", "updated_at") VALUES (uuidv7(), $1, $2, false, now()) RETURNING "id"`, [`off-${tag}`, `Off ${tag}`])).rows[0].id;
});

after(async () => {
  await pool.query(`DELETE FROM "curation_item" WHERE "source_name" = $1`, [SOURCE]).catch(() => {});
  const prompts = (await pool.query(`SELECT "id" FROM "prompt" WHERE "owner_id" = ANY($1)`, [Object.values(U)])).rows.map((r) => r.id);
  await pool.query(`DELETE FROM "prompt" WHERE "id" = ANY($1)`, [prompts]).catch(() => {});
  await pool.query(`DELETE FROM "tag" WHERE "slug" LIKE $1`, [`%-${tag}`]).catch(() => {});
  await pool.query(`DELETE FROM "hub" WHERE "id" = ANY($1)`, [[hubId, offHubId]]).catch(() => {});
  await pool.query(`DELETE FROM "user" WHERE "id" = ANY($1)`, [Object.values(U)]).catch(() => {});
  await pool.end();
  await db.$disconnect();
});

describe("reading cards", () => {
  it("shows a candidate with its tags, hub and source, oldest waiting one first", async () => {
    const first = await candidate({ title: `First ${tag}` });
    await new Promise((resolve) => setTimeout(resolve, 15));
    await candidate({ title: `Second ${tag}` });
    const item = await curation.getItem(first.id);
    assert.equal(item?.title, `First ${tag}`);
    assert.equal(item?.text, first.body);
    assert.equal(item?.hubName, `Hub ${tag}`);
    assert.deepEqual(item?.tags, [{ name: "Study", slug: `study-${tag}` }]);
    assert.equal(item?.status, "pending");
    const next = await curation.nextItem("pending", SOURCE);
    assert.equal(next?.id, first.id, "the oldest waiting prompt comes first");
    assert.equal(await curation.nextItem("pending", `nobody ${tag}`), null);
    assert.equal((await curation.nextItem("second_look", SOURCE)), null);
    assert.equal(await curation.getItem("00000000-0000-0000-0000-000000000000"), null);
  });

  it("counts by outcome and lists the source", async () => {
    await candidate();
    await candidate();
    const counts = await curation.getCounts();
    assert.ok(counts.sources.includes(SOURCE));
    assert.ok(counts.byStatus.pending >= 2);
  });

  it("lists active hubs only, and official accounts that are not banned", async () => {
    const hubs = await curation.listActiveHubs();
    assert.ok(hubs.some((hub) => hub.id === hubId));
    assert.ok(!hubs.some((hub) => hub.id === offHubId));
    const publishers = (await curation.listPublishers()).map((p) => p.userId);
    assert.ok(publishers.includes(U.official));
    assert.ok(!publishers.includes(U.bannedOfficial));
    assert.ok(!publishers.includes(U.plain));
  });
});

describe("editing", () => {
  it("saves every field, recomputes the duplicate hash, moves the version time and writes an audit entry", async () => {
    const item = await candidate();
    const updated = await curation.saveEdits(edits(item));
    assert.ok(updated.getTime() > item.updatedAt.getTime());
    const saved = await row(item.id);
    assert.equal(saved.title, "Edited title");
    assert.match(saved.body, /^Edited body \{name\} /);
    assert.equal(saved.best_model, "Claude");
    assert.equal(saved.example_input, null, "an empty optional field is stored as null");
    assert.equal(saved.content_hash, (await pool.query(`SELECT "prompy_curation_hash"($1) AS h`, [saved.body])).rows[0].h);
    assert.equal(await auditCount("curation.edit", item.id), 1);
  });

  it("can remove and add tags", async () => {
    const item = await candidate();
    await curation.saveEdits(edits(item, { tags: [{ name: "New one", slug: `new-one-${tag}` }, { name: "Other", slug: `other-${tag}` }], aiTools: [] }));
    const saved = await row(item.id);
    assert.deepEqual(saved.tags.map((t: { slug: string }) => t.slug), [`new-one-${tag}`, `other-${tag}`]);
    assert.deepEqual(saved.ai_tools, []);
  });

  it("refuses a page that is out of date, a missing item, an inactive hub, and empty text", async () => {
    const item = await candidate();
    await curation.saveEdits(edits(item));
    assert.equal(await refusal(curation.saveEdits(edits(item, { title: "Late" }))), "curation_stale");
    const fresh = await candidate();
    assert.equal(await refusal(curation.saveEdits(edits({ id: "00000000-0000-0000-0000-000000000000", updatedAt: new Date() }))), "curation_not_found");
    assert.equal(await refusal(curation.saveEdits(edits(fresh, { hubId: offHubId }))), "curation_hub");
    assert.equal(await refusal(curation.saveEdits(edits(fresh, { text: "   " }))), "curation_incomplete");
  });

  it("refuses someone who is not on the staff", async () => {
    const item = await candidate();
    assert.notEqual(await refusal(curation.saveEdits(edits(item, { actorId: U.plain }))), "");
    assert.notEqual(await refusal(curation.saveEdits(edits(item, { actorId: U.bannedOfficial }))), "");
    assert.equal((await row(item.id)).title, item.title, "nothing changed");
  });

  it("is limited by the database too: no tag list over eight, no bad licence, no repeated text", async () => {
    const item = await candidate();
    const nine = Array.from({ length: 9 }, (_, i) => ({ name: `t${i}`, slug: `t${i}-${tag}` }));
    await assert.rejects(curation.saveEdits(edits(item, { tags: nine })));
    await assert.rejects(candidate({ license: "gpl-3.0" }));
    await assert.rejects(candidate({ license: "cc-by-nc-4.0" }));
    await assert.rejects(pool.query(`UPDATE "curation_item" SET "body" = $2, "content_hash" = "prompy_curation_hash"($2) WHERE "id" = $1`, [item.id, (await candidate()).body]));
    const other = await candidate();
    assert.equal(await refusal(curation.saveEdits(edits(item, { text: other.body.toUpperCase() }))), "curation_duplicate", "the same text in another case and spacing is the same prompt");
  });
});

describe("saving and deciding together", () => {
  it("commits the edits and the decision as one step", async () => {
    const item = await candidate();
    await curation.saveEdits(edits(item, { title: "Together", decision: "second_look", note: "look again" }));
    const saved = await row(item.id);
    assert.equal(saved.title, "Together");
    assert.equal(saved.status, "second_look");
    assert.equal(saved.decision_note, "look again");
  });

  it("rolls the edits back when the decision is refused, so nothing is half done", async () => {
    const item = await candidate({ hub_id: null });
    assert.equal(await refusal(curation.saveEdits(edits(item, { title: "Never saved", hubId: "", decision: "accepted" }))), "curation_incomplete");
    const saved = await row(item.id);
    assert.equal(saved.title, item.title, "the edits did not stick");
    assert.equal(saved.status, "pending");
    assert.equal(saved.updated_at.getTime(), item.updatedAt.getTime());
  });

  it("refuses an edit with a decision when the prompt was published meanwhile, keeping the edits out", async () => {
    const item = await candidate({ status: "accepted" });
    await curation.publishAccepted({ actorId: U.admin, ownerId: U.official, limit: 50 });
    assert.equal((await row(item.id)).status, "published");
    assert.equal(await refusal(curation.saveEdits(edits(item, { title: "Too late", decision: "rejected" }))), "curation_stale");
    assert.notEqual((await row(item.id)).title, "Too late");
  });
});

describe("deciding", () => {
  const decide = (item: { id: string; updatedAt: Date }, decision: string, note = "", actorId = U.reviewer) => curation.decide({ actorId, itemId: item.id, decision, note, expected: item.updatedAt });
  const fresh = async (id: string) => ({ id, updatedAt: (await row(id)).updated_at as Date });

  it("accepts, marks for a second glance, rejects and reopens, recording who and why", async () => {
    const item = await candidate();
    await decide(item, "second_look", "check the licence");
    let saved = await row(item.id);
    assert.equal(saved.status, "second_look");
    assert.equal(saved.decided_by, U.reviewer);
    assert.equal(saved.decision_note, "check the licence");
    assert.ok((await curation.listBatch("second_look")).some((entry) => entry.id === item.id), "it is on the second-glance list");

    await decide(await fresh(item.id), "accepted", "", U.admin);
    saved = await row(item.id);
    assert.equal(saved.status, "accepted");
    assert.equal(saved.decided_by, U.admin);
    assert.equal(saved.decision_note, null);

    await decide(await fresh(item.id), "rejected", "absurd");
    assert.equal((await row(item.id)).status, "rejected");
    await decide(await fresh(item.id), "pending");
    saved = await row(item.id);
    assert.equal(saved.status, "pending");
    assert.equal(saved.decided_by, null, "putting it back clears the decision");
    assert.equal(saved.decided_at, null);
    assert.equal(await auditCount("curation.decide", item.id), 4);
  });

  it("will not accept without a hub or an about text, nor into an inactive hub", async () => {
    const noHub = await candidate({ hub_id: null });
    assert.equal(await refusal(decide(noHub, "accepted")), "curation_incomplete");
    const noAbout = await candidate({ about: "" });
    assert.equal(await refusal(decide(noAbout, "accepted")), "curation_incomplete");
    const off = await candidate({ hub_id: offHubId });
    assert.equal(await refusal(decide(off, "accepted")), "curation_incomplete");
    assert.equal((await row(noHub.id)).status, "pending");
    // Rejecting and marking never need them.
    await decide(noHub, "second_look");
    assert.equal((await row(noHub.id)).status, "second_look");
  });

  it("refuses a stale page, an unknown decision, a long note, a rejected prompt's edit and a stranger", async () => {
    const item = await candidate();
    await decide(item, "accepted");
    assert.equal(await refusal(decide(item, "rejected")), "curation_stale", "the first decision moved the version");
    const again = await candidate();
    assert.equal(await refusal(decide(again, "published")), "curation_decision");
    assert.equal(await refusal(decide(again, "accepted", "x".repeat(501))), "curation_note_too_long");
    assert.notEqual(await refusal(decide(again, "accepted", "", U.plain)), "");
    await decide(again, "rejected");
    assert.equal(await refusal(curation.saveEdits(edits(await fresh(again.id)))), "curation_stale", "a rejected prompt must be reopened first");
  });
});

describe("publishing", () => {
  const publish = (actorId: string, ownerId: string, limit = 50) => curation.publishAccepted({ actorId, ownerId, limit });
  const accepted = async (over: Record<string, unknown> = {}) => {
    const item = await candidate({ status: "accepted", ...over });
    return item;
  };

  it("lets only an admin publish, and only as an official, unbanned account", async () => {
    await accepted();
    assert.equal(await refusal(publish(U.reviewer, U.official)), "curation_not_admin");
    assert.notEqual(await refusal(publish(U.plain, U.official)), "", "a member is refused");
    assert.equal(await refusal(publish(U.admin, U.plain)), "curation_owner");
    assert.equal(await refusal(publish(U.admin, U.bannedOfficial)), "curation_owner");
    assert.equal(await refusal(publish(U.admin, "no-such-user")), "curation_owner");
    assert.equal(await refusal(publish(U.admin, U.official, 0)), "curation_decision");
  });

  it("publishes accepted prompts as real, public prompts of the official account", async () => {
    await pool.query(`UPDATE "curation_item" SET "status" = 'rejected' WHERE "source_name" = $1 AND "status" = 'accepted'`, [SOURCE]);
    const one = await accepted({ title: `Publish me ${tag}`, tags: [{ name: "Study", slug: `study-${tag}` }, { name: "Maths", slug: `maths-${tag}` }] });
    const two = await accepted({ example_output: null, ai_tools: [] });
    const result = await publish(U.admin, U.official);
    assert.deepEqual(result, { published: 2, failed: 0 });

    const saved = await row(one.id);
    assert.equal(saved.status, "published");
    assert.ok(saved.published_prompt_id && saved.published_at);
    const prompt = (await pool.query(`SELECT * FROM "prompt" WHERE "id" = $1`, [saved.published_prompt_id])).rows[0];
    assert.equal(prompt.owner_id, U.official);
    assert.equal(prompt.status, "published");
    assert.equal(prompt.visibility, "public");
    assert.equal(prompt.access, "free");
    assert.equal(prompt.is_seed, false);
    assert.match(prompt.slug, /^publish-me-cu[a-z0-9]+-[0-9a-f]{6}$/);

    const revision = (await pool.query(`SELECT * FROM "prompt_revision" WHERE "id" = $1`, [prompt.published_revision_id])).rows[0];
    assert.equal(revision.state, "approved");
    assert.equal(revision.title, `Publish me ${tag}`);
    assert.equal(revision.summary, "A short description.");
    assert.equal(revision.hub_id, hubId);
    assert.equal(revision.author_id, U.official);
    assert.equal(revision.content_hash, saved.content_hash);
    assert.deepEqual(revision.placeholders, [{ key: "role", label: "role" }, { key: "task", label: "task" }]);
    assert.match(revision.attribution, /By Someone/);
    assert.ok(revision.attribution.includes(SOURCE) && revision.attribution.includes("CC0 1.0") && revision.attribution.includes("https://example.com/source"));

    assert.equal((await pool.query(`SELECT "body" FROM "prompt_revision_body" WHERE "revision_id" = $1`, [revision.id])).rows[0].body, one.body);
    const example = (await pool.query(`SELECT "sample_input", "output" FROM "example" WHERE "revision_id" = $1`, [revision.id])).rows;
    assert.deepEqual(example, [{ sample_input: "role: tutor", output: "Sure, here is the plan." }]);
    const tags = (await pool.query(`SELECT t."slug", t."kind"::text AS kind FROM "revision_tag" rt JOIN "tag" t ON t."id" = rt."tag_id" WHERE rt."revision_id" = $1 ORDER BY t."slug"`, [revision.id])).rows;
    assert.deepEqual(tags, [
      { slug: `chatgpt-${tag}`, kind: "ai_tool" }, { slug: `maths-${tag}`, kind: "topic" }, { slug: `study-${tag}`, kind: "topic" },
    ]);

    const decision = (await pool.query(`SELECT "reviewer_id", "decision"::text AS decision FROM "review_decision" WHERE "revision_id" = $1`, [revision.id])).rows;
    assert.deepEqual(decision, [{ reviewer_id: U.admin, decision: "approve" }]);
    assert.equal((await pool.query(`SELECT count(*)::int n FROM "example" WHERE "revision_id" = (SELECT "published_revision_id" FROM "prompt" WHERE "id" = $1)`, [(await row(two.id)).published_prompt_id])).rows[0].n, 0, "no example output, no example");
    assert.equal(await auditCount("review.approve", revision.id), 1);
    assert.equal((await pool.query(`SELECT count(*)::int n FROM "audit_log" WHERE "action" = 'curation.publish' AND "target_id" = $1 AND "actor_id" = $2 AND ("data"->>'published')::int = 2`, [U.official, U.admin])).rows[0].n, 1);
  });

  it("freezes a published prompt and publishes nothing twice", async () => {
    const item = await accepted();
    await publish(U.admin, U.official);
    const saved = await row(item.id);
    assert.equal(saved.status, "published");
    assert.equal(await refusal(curation.saveEdits(edits({ id: item.id, updatedAt: saved.updated_at }))), "curation_stale");
    assert.equal(await refusal(curation.decide({ actorId: U.admin, itemId: item.id, decision: "rejected", note: "", expected: saved.updated_at })), "curation_stale");
    assert.deepEqual(await publish(U.admin, U.official), { published: 0, failed: 0 });
  });

  it("keeps a failing prompt accepted with the reason and still publishes the rest", async () => {
    const existing = await candidate({ status: "pending" });
    // A prompt with this exact text already exists on Prompy.
    const dupPrompt = (await pool.query(`INSERT INTO "prompt" ("id", "slug", "owner_id", "updated_at") VALUES (uuidv7(), $1, $2, now()) RETURNING "id"`, [`dup-${tag}`, U.official])).rows[0].id;
    await pool.query(`INSERT INTO "prompt_revision" ("id", "prompt_id", "version", "title", "content_hash", "updated_at") VALUES (uuidv7(), $1, 1, 'Existing', $2, now())`, [dupPrompt, (await row(existing.id)).content_hash]);
    await pool.query(`DELETE FROM "curation_item" WHERE "id" = $1`, [existing.id]);
    const dup = await accepted({ body: existing.body });
    const clash = await accepted({ ai_tools: [{ name: "Study", slug: `study-${tag}` }] });
    const noHub = await accepted({ hub_id: null });
    const fine = await accepted();

    const result = await publish(U.admin, U.official);
    assert.deepEqual(result, { published: 1, failed: 3 });
    assert.equal((await row(fine.id)).status, "published");
    for (const [item, reason] of [[dup, /same text already exists/], [clash, /clashes with an existing tag/], [noHub, /choose an active hub/]] as const) {
      const saved = await row(item.id);
      assert.equal(saved.status, "accepted", "stays on the accepted list");
      assert.match(saved.publish_error, reason);
      assert.equal(saved.published_prompt_id, null);
    }
    assert.equal((await pool.query(`SELECT count(*)::int n FROM "prompt_revision" WHERE "title" = $1`, [dup.title])).rows[0].n, 0, "a failed prompt leaves nothing behind");

    // Fixing the cause clears the error and the next publish takes it.
    await curation.saveEdits(edits(await (async () => ({ id: noHub.id, updatedAt: (await row(noHub.id)).updated_at }))(), { title: `Fixed ${tag}`, text: `Fixed text for {thing} ${tag} enough words here` }));
    assert.equal((await row(noHub.id)).publish_error, null);
    assert.deepEqual(await publish(U.admin, U.official), { published: 1, failed: 2 });
  });

  it("treats text that differs only by vertical tab or spacing at the ends as the same text", async () => {
    const hash = async (text: string) => (await pool.query(`SELECT "prompy_curation_hash"($1) AS h`, [text])).rows[0].h;
    assert.equal(await hash("\u000b Same   text\r\nhere "), await hash("same text here"));
  });

  it("refuses to publish with the source cut off, with a clear reason", async () => {
    const item = await accepted({ credit: "c".repeat(300) });
    const result = await publish(U.admin, U.official);
    assert.equal(result.failed >= 1, true);
    const saved = await row(item.id);
    assert.equal(saved.status, "accepted");
    assert.match(saved.publish_error, /longer than 300 characters/);
    assert.equal(saved.published_prompt_id, null);
    await pool.query(`UPDATE "curation_item" SET "status" = 'rejected' WHERE "id" = $1`, [item.id]);
  });

  it("tries the ones that failed before after the ones not yet tried", async () => {
    await pool.query(`UPDATE "curation_item" SET "status" = 'rejected' WHERE "source_name" = $1 AND "status" = 'accepted'`, [SOURCE]);
    const failing = await accepted({ hub_id: null });
    await publish(U.admin, U.official);
    assert.ok((await row(failing.id)).publish_error, "it failed and says why");
    await new Promise((resolve) => setTimeout(resolve, 15));
    const fresh = await accepted();
    assert.deepEqual(await publish(U.admin, U.official, 1), { published: 1, failed: 0 });
    assert.equal((await row(fresh.id)).status, "published", "the new one went first although the failed one is older");
    assert.equal((await row(failing.id)).status, "accepted");
    const listed = (await curation.listBatch("accepted")).map((entry) => entry.id);
    assert.ok(listed.includes(failing.id), "the failed one stays visible");
    await pool.query(`UPDATE "curation_item" SET "status" = 'rejected' WHERE "id" = $1`, [failing.id]);
  });

  it("publishes at most the limit, oldest decision first", async () => {
    await pool.query(`UPDATE "curation_item" SET "status" = 'rejected' WHERE "source_name" = $1 AND "status" = 'accepted'`, [SOURCE]);
    const early = await accepted();
    await new Promise((resolve) => setTimeout(resolve, 15));
    const late = await accepted();
    assert.deepEqual(await publish(U.admin, U.official, 1), { published: 1, failed: 0 });
    assert.equal((await row(early.id)).status, "published");
    assert.equal((await row(late.id)).status, "accepted");
    assert.equal((await curation.listBatch("accepted")).some((entry) => entry.id === late.id), true);
  });
});
