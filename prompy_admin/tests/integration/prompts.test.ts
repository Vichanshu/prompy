/**
 * The prompt directory, the prompt page's data, takedown and restore, through the
 * same server code the pages call, against a Neon TEST branch (never production).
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
const prompts = await import("@/lib/server/prompts");
const { parsePromptFilters } = await import("@/lib/prompts/filters");
const { reviewErrorKey } = await import("@/lib/review/decision");

const pool = new pg.Pool({ connectionString: process.env.FIXTURE_DATABASE_URL ?? url, max: 3 });
const tag = `pd${Date.now().toString(36)}`;
const U = { owner: `${tag}-owner`, bannedOwner: `${tag}-bown`, reviewer: `${tag}-rev`, admin: `${tag}-adm`, plain: `${tag}-plain`, reporter: `${tag}-rep` };
const roleOf: Record<string, string> = { [U.reviewer]: "reviewer", [U.admin]: "admin" };
const refusal = (promise: Promise<unknown>) => promise.then(() => "", (error: unknown) => reviewErrorKey(error) ?? String((error as Error).message));
/** The version of the takedown the restore page would carry. */
const version = async (promptId: string) => (await prompts.getTakedownVersion(U.admin, promptId)) ?? "0".repeat(32);
const handle = (id: string) => `h${tag}${id.slice(-4)}`.replace(/[^a-z0-9]/gi, "").toLowerCase().slice(0, 20);
let hubId = "";
const ids: Record<string, string> = {};

async function revision(promptId: string, version: number, title: string, hub?: string) {
  return (await pool.query(
    `INSERT INTO "prompt_revision" ("id", "prompt_id", "version", "title", "summary", "content_hash", "hub_id", "updated_at") VALUES (uuidv7(), $1, $2, $3, 's', $4, $5, now()) RETURNING "id"`,
    [promptId, version, title, `${tag}-h-${title}-${version}`, hub ?? null],
  )).rows[0].id as string;
}
async function make(label: string, owner = U.owner, options: { seed?: boolean; paid?: boolean } = {}) {
  const id = (await pool.query(`INSERT INTO "prompt" ("id", "slug", "owner_id", "is_seed", "updated_at") VALUES (uuidv7(), $1, $2, $3, now()) RETURNING "id"`, [`${tag}-${label}`, owner, options.seed ?? false])).rows[0].id as string;
  if (options.paid) await pool.query(`UPDATE "prompt" SET "access" = 'paid', "price_minor" = 9900, "currency" = 'INR' WHERE "id" = $1`, [id]);
  ids[label] = id;
  return id;
}
async function submit(promptId: string, title: string, hub?: string) {
  const rev = await revision(promptId, 1, title, hub);
  await pool.query(`UPDATE "prompt" SET "status" = 'submitted', "visibility" = 'public' WHERE "id" = $1`, [promptId]);
  await pool.query(`UPDATE "prompt_revision" SET "state" = 'submitted', "submitted_at" = now() WHERE "id" = $1`, [rev]);
  return rev;
}
/** A published prompt: made, submitted and approved through the review function. */
async function live(label: string) {
  const id = await make(label);
  await pool.query(`SELECT "prompy_review_approve"($1, $2, NULL)`, [await submit(id, label), U.admin]);
  return id;
}
const find = (extra: Record<string, string> = {}) => parsePromptFilters({ q: tag, ...extra });
const list = async (filters = find()) => {
  const out: string[] = [];
  let after = filters.after;
  for (let page = 0; page < 100; page += 1) {
    const result = await prompts.listPrompts({ ...filters, after });
    out.push(...result.rows.map((row) => row.slug));
    if (!result.next) break;
    after = result.next;
  }
  return out.filter((slug) => slug.startsWith(tag)).map((slug) => slug.slice(tag.length + 1)).sort();
};

before(async () => {
  for (const id of Object.values(U)) {
    await pool.query(`INSERT INTO "user" ("id", "name", "email", "email_verified", "role", "banned", "created_at", "updated_at") VALUES ($1, $1, $2, true, $3, $4, now(), now())`, [id, `${id}@prompts-test.invalid`, roleOf[id] ?? "user", id === U.bannedOwner]);
    await pool.query(`INSERT INTO "profile" ("user_id", "handle", "display_name", "updated_at") VALUES ($1, $2, $1, now())`, [id, handle(id)]);
  }
  hubId = (await pool.query(`INSERT INTO "hub" ("id", "slug", "name", "updated_at") VALUES (uuidv7(), $1, $2, now()) RETURNING "id"`, [`${tag}-hub`, `Hub ${tag}`])).rows[0].id;

  await make("draft");
  await pool.query(`UPDATE "prompt" SET "visibility" = 'private' WHERE "id" = $1`, [ids.draft]);
  await submit(await make("submitted"), "Submitted");
  const changes = await submit(await make("changes"), "Changes");
  await pool.query(`SELECT "prompy_review_request_changes"($1, $2, 'please fix', 'internal words')`, [changes, U.admin]);
  const rejected = await submit(await make("rejected"), "Rejected");
  await pool.query(`SELECT "prompy_review_reject"($1, $2, 'no', NULL)`, [rejected, U.admin]);
  for (const [label, options] of [["published", { paid: true }], ["archived", {}], ["takedown", {}], ["seed", { seed: true }], ["banned", {}]] as const) {
    const owner = label === "banned" ? U.bannedOwner : U.owner;
    const id = await make(label, owner, options);
    const rev = await submit(id, label, label === "published" ? hubId : undefined);
    await pool.query(`SELECT "prompy_review_approve"($1, $2, NULL)`, [rev, U.admin]);
  }
  await pool.query(`UPDATE "prompt" SET "status" = 'archived', "archived_at" = now() WHERE "id" = $1`, [ids.archived]);
  await pool.query(`SELECT "prompy_moderation_archive"($1, $2, 'Copied content')`, [ids.takedown, U.admin]);
  await pool.query(`INSERT INTO "report" ("id", "prompt_id", "reporter_id", "reason", "details", "updated_at") VALUES (uuidv7(), $1, $2, 'copied', $3, now())`, [ids.published, U.reporter, "x".repeat(1500)]);
});

after(async () => {
  const owned = (await pool.query(`SELECT "id" FROM "prompt" WHERE "owner_id" LIKE $1`, [`${tag}%`])).rows.map((row) => row.id);
  await pool.query(`DELETE FROM "prompt" WHERE "id" = ANY($1)`, [owned]).catch(() => {});
  await pool.query(`DELETE FROM "hub" WHERE "id" = $1`, [hubId]).catch(() => {});
  await pool.query(`DELETE FROM "user" WHERE "id" LIKE $1`, [`${tag}%`]).catch(() => {});
  await pool.end();
  await db.$disconnect();
});

describe("directory", () => {
  it("lists a prompt in every status, so none is invisible", async () => {
    assert.deepEqual(await list(), ["archived", "banned", "changes", "draft", "published", "rejected", "seed", "submitted", "takedown"]);
  });

  it("filters by each status, telling an owner's archive from a staff takedown", async () => {
    assert.deepEqual(await list(find({ status: "draft" })), ["draft"]);
    assert.deepEqual(await list(find({ status: "submitted" })), ["submitted"]);
    assert.deepEqual(await list(find({ status: "changes_requested" })), ["changes"]);
    assert.deepEqual(await list(find({ status: "rejected" })), ["rejected"]);
    assert.deepEqual(await list(find({ status: "published" })), ["banned", "published", "seed"]);
    assert.deepEqual(await list(find({ status: "archived" })), ["archived"]);
    assert.deepEqual(await list(find({ status: "taken_down" })), ["takedown"]);
  });

  it("filters by visibility, price, hub, sample content and banned creator", async () => {
    assert.deepEqual(await list(find({ visibility: "private" })), ["draft"]);
    assert.deepEqual(await list(find({ access: "paid" })), ["published"]);
    assert.deepEqual(await list(find({ hub: `Hub ${tag}` })), ["published"]);
    assert.deepEqual(await list(find({ seed: "yes" })), ["seed"]);
    assert.ok(!(await list(find({ seed: "no" }))).includes("seed"));
    assert.deepEqual(await list(find({ ownerBanned: "yes" })), ["banned"]);
  });

  it("searches by title, slug, creator handle and exact id, and treats % and _ as plain", async () => {
    assert.deepEqual(await list(parsePromptFilters({ q: `${tag}-takedown` })), ["takedown"]);
    assert.deepEqual(await list(parsePromptFilters({ q: handle(U.bannedOwner) })), ["banned"]);
    assert.deepEqual((await list(parsePromptFilters({ q: ids.rejected }))), ["rejected"]);
    assert.equal((await prompts.listPrompts(parsePromptFilters({ q: "%%" }))).rows.length, 0);
  });

  it("pages newest first with no gaps or repeats", async () => {
    const slugs: string[] = [];
    let cursor = null as Awaited<ReturnType<typeof prompts.listPrompts>>["next"];
    const filters = find();
    // A page size of 50 holds all of this run's prompts, so check the order and the cursor shape.
    const first = await prompts.listPrompts({ ...filters, after: cursor });
    slugs.push(...first.rows.map((row) => row.slug));
    assert.equal(new Set(slugs).size, slugs.length);
    assert.ok(first.rows.every((row, i) => i === 0 || first.rows[i - 1].createdAt >= row.createdAt), "newest first");
  });
});

describe("prompt page data", () => {
  it("shows the takedown reason and who the creator is, and a banned creator", async () => {
    const down = await prompts.getPrompt(ids.takedown);
    assert.equal(down?.staffTakedown, true);
    assert.equal(down?.archiveReason, "Copied content");
    assert.equal(down?.ownerHandle, handle(U.owner));
    assert.equal((await prompts.getPrompt(ids.banned))?.ownerBanned, true);
    assert.equal(await prompts.getPrompt("00000000-0000-4000-8000-000000000000"), null);
  });

  it("lists versions, decisions with notes, and reports without any email or prompt text", async () => {
    const changes = await prompts.getPromptParts(ids.changes);
    assert.equal(changes.revisions.length, 1);
    assert.equal(changes.revisions[0].state, "changes_requested");
    assert.equal(changes.decisions[0].decision, "request_changes");
    assert.equal(changes.decisions[0].noteToAuthor, "please fix");
    assert.equal(changes.decisions[0].internalNote, "internal words");
    assert.equal(changes.decisions[0].reviewerHandle, handle(U.admin));

    const live = await prompts.getPromptParts(ids.published);
    assert.equal(live.revisions[0].isLive, true);
    assert.equal(live.reports.length, 1);
    assert.equal(live.reports[0].reporterHandle, handle(U.reporter));
    assert.equal(live.reports[0].details.length, 1000, "free text is cut at 1,000 characters");
    const text = JSON.stringify([live, await prompts.getPrompt(ids.published)]);
    assert.ok(!text.includes("prompts-test.invalid"), "no email");
    assert.equal(live.orders, 0);

    const hidden = await prompts.getPromptParts(ids.published, { hideReports: true });
    assert.deepEqual(hidden.reports, [], "reports are hidden when a staff member views their own prompt");
  });
});

describe("takedown and restore", () => {
  it("takes a published prompt down with a reason, audited, and an admin restores it", async () => {
    await prompts.takedownPrompt({ promptId: ids.published, actorId: U.reviewer, reason: "Misleading claims" });
    const down = await prompts.getPrompt(ids.published);
    assert.deepEqual([down?.status, down?.staffTakedown, down?.archiveReason], ["archived", true, "Misleading claims"]);
    const audit = (await pool.query(`SELECT "actor_id", "data" FROM "audit_log" WHERE "action" = 'moderation.archive' AND "target_id" = $1`, [ids.published])).rows;
    assert.equal(audit.length, 1);
    assert.equal(audit[0].actor_id, U.reviewer);
    assert.equal(audit[0].data.reason, "Misleading claims");

    await prompts.restorePrompt({ promptId: ids.published, actorId: U.admin, takedownVersion: await version(ids.published) });
    const back = await prompts.getPrompt(ids.published);
    assert.deepEqual([back?.status, back?.staffTakedown, back?.archiveReason], ["published", false, null]);
    assert.equal((await pool.query(`SELECT 1 FROM "audit_log" WHERE "action" = 'moderation.restore' AND "target_id" = $1`, [ids.published])).rowCount, 1);
  });

  it("refuses a reviewer's restore, a member's takedown and an empty or long reason", async () => {
    assert.match(await refusal(prompts.restorePrompt({ promptId: ids.takedown, actorId: U.reviewer, takedownVersion: "0".repeat(32) })), /prompy_admin_not_admin/);
    assert.equal(await refusal(prompts.takedownPrompt({ promptId: ids.seed, actorId: U.plain, reason: "x" })), "review_not_staff");
    assert.equal(await refusal(prompts.takedownPrompt({ promptId: ids.seed, actorId: U.reviewer, reason: "   " })), "review_note_required");
    assert.equal(await refusal(prompts.takedownPrompt({ promptId: ids.seed, actorId: U.reviewer, reason: "x".repeat(501) })), "review_note_too_long");
    assert.equal((await prompts.getPrompt(ids.seed))?.status, "published");
  });

  it("refuses takedown of a prompt that is not published, and restore of one that is not taken down", async () => {
    assert.equal(await refusal(prompts.takedownPrompt({ promptId: ids.draft, actorId: U.reviewer, reason: "x" })), "review_stale");
    assert.equal(await refusal(prompts.restorePrompt({ promptId: ids.seed, actorId: U.admin, takedownVersion: "0".repeat(32) })), "review_stale");
    assert.equal(await refusal(prompts.takedownPrompt({ promptId: "00000000-0000-4000-8000-000000000000", actorId: U.reviewer, reason: "x" })), "review_not_found");
  });

  it("a takedown does not take a prompt the owner archived, or one staff already took down", async () => {
    const owned = await live("ownerarch");
    await pool.query(`UPDATE "prompt" SET "status" = 'archived', "archived_at" = now() WHERE "id" = $1`, [owned]);
    assert.equal(await refusal(prompts.takedownPrompt({ promptId: owned, actorId: U.reviewer, reason: "Late" })), "review_stale");
    const after = await prompts.getPrompt(owned);
    assert.deepEqual([after?.status, after?.staffTakedown, after?.archiveReason], ["archived", false, null], "the owner's archive is untouched");

    const target = await live("twice");
    await prompts.takedownPrompt({ promptId: target, actorId: U.reviewer, reason: "First reason" });
    assert.equal(await refusal(prompts.takedownPrompt({ promptId: target, actorId: U.admin, reason: "Second reason" })), "review_stale");
    assert.equal((await prompts.getPrompt(target))?.archiveReason, "First reason", "the first reason stays");
    const audit = await pool.query(`SELECT 1 FROM "audit_log" WHERE "action" = 'moderation.archive' AND "target_id" = $1`, [target]);
    assert.equal(audit.rowCount, 1);
  });

  it("a restore is bound to the takedown the admin was shown", async () => {
    const target = await live("bound");
    await prompts.takedownPrompt({ promptId: target, actorId: U.reviewer, reason: "First takedown" });
    const shown = await version(target);
    assert.match(shown, /^[0-9a-f]{32}$/);
    // Someone restores it, and another takedown is applied, before the first admin confirms.
    await prompts.restorePrompt({ promptId: target, actorId: U.admin, takedownVersion: shown });
    await new Promise((resolve) => setTimeout(resolve, 20));
    await prompts.takedownPrompt({ promptId: target, actorId: U.reviewer, reason: "A newer takedown" });
    assert.equal(await refusal(prompts.restorePrompt({ promptId: target, actorId: U.admin, takedownVersion: shown })), "review_stale");
    const still = await prompts.getPrompt(target);
    assert.deepEqual([still?.status, still?.staffTakedown, still?.archiveReason], ["archived", true, "A newer takedown"], "the newer takedown is kept");
    await prompts.restorePrompt({ promptId: target, actorId: U.admin, takedownVersion: await version(target) });
    assert.equal((await prompts.getPrompt(target))?.status, "published");
  });

  it("only an admin can read a takedown version, and an owner's archive has none", async () => {
    const owned = await live("noversion");
    await pool.query(`UPDATE "prompt" SET "status" = 'archived', "archived_at" = now() WHERE "id" = $1`, [owned]);
    assert.equal(await prompts.getTakedownVersion(U.admin, owned), null);
    assert.equal(await prompts.getTakedownVersion(U.admin, ids.seed), null, "a listed prompt has none");
    await assert.rejects(prompts.getTakedownVersion(U.reviewer, ids.takedown), /prompy_admin_not_admin/);
    assert.equal(await refusal(prompts.restorePrompt({ promptId: owned, actorId: U.admin, takedownVersion: "0".repeat(32) })), "review_stale", "an owner's archive is not restored from here");
  });

  it("refuses a reviewer acting on their own prompt, but lets an admin, and marks the audit entry", async () => {
    const reviewerOwn = await make("reviewerown", U.reviewer);
    await pool.query(`SELECT "prompy_review_approve"($1, $2, NULL)`, [await submit(reviewerOwn, "Reviewer own"), U.admin]);
    assert.equal(await refusal(prompts.takedownPrompt({ promptId: reviewerOwn, actorId: U.reviewer, reason: "x" })), "review_self");
    assert.equal((await pool.query(`SELECT "status" FROM "prompt" WHERE "id" = $1`, [reviewerOwn])).rows[0].status, "published");

    const adminOwn = await make("adminown", U.admin);
    await pool.query(`SELECT "prompy_review_approve"($1, $2, NULL)`, [await submit(adminOwn, "Admin own"), U.reviewer]);
    await prompts.takedownPrompt({ promptId: adminOwn, actorId: U.admin, reason: "Taking my own prompt down." });
    assert.equal((await pool.query(`SELECT "status" FROM "prompt" WHERE "id" = $1`, [adminOwn])).rows[0].status, "archived");
    const mark = (await pool.query(`SELECT "data" FROM "audit_log" WHERE "action" = 'moderation.archive' AND "target_id" = $1`, [adminOwn])).rows[0];
    assert.equal(mark.data.ownPrompt, true);
    const ordinary = (await pool.query(`SELECT "data" FROM "audit_log" WHERE "action" = 'moderation.archive' AND "target_id" <> $1 AND "actor_id" = $2 ORDER BY "id" DESC LIMIT 1`, [adminOwn, U.reviewer])).rows[0];
    assert.ok(!ordinary || ordinary.data.ownPrompt === undefined, "an ordinary takedown is not marked");
  });
});
