/**
 * The review queue and decisions against a Neon TEST branch (never production),
 * using the same server code the admin pages call.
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
const review = await import("@/lib/server/review");
const { reviewErrorKey } = await import("@/lib/review/decision");
const { parseQueueFilters } = await import("@/lib/review/queue");

const pool = new pg.Pool({ connectionString: process.env.FIXTURE_DATABASE_URL ?? url, max: 3 });
const tag = `rv${Date.now().toString(36)}`;
const U = { owner: `${tag}-owner`, reviewer: `${tag}-rev`, admin: `${tag}-adm`, superadmin: `${tag}-sup`, plain: `${tag}-plain`, banned: `${tag}-ban`, selfRev: `${tag}-self` };
const roleOf: Record<string, string> = { [U.reviewer]: "reviewer", [U.admin]: "admin", [U.superadmin]: "superadmin", [U.banned]: "reviewer", [U.selfRev]: "reviewer" };

async function submitted(owner: string, title: string, options: { paid?: boolean } = {}) {
  const prompt = (await pool.query(
    `INSERT INTO "prompt" ("id", "slug", "owner_id", "updated_at") VALUES (uuidv7(), $1, $2, now()) RETURNING "id"`,
    [`${tag}-${title.toLowerCase().replace(/\W+/g, "-")}`, owner],
  )).rows[0].id as string;
  if (options.paid) await pool.query(`UPDATE "prompt" SET "access" = 'paid', "price_minor" = 9900, "currency" = 'INR' WHERE "id" = $1`, [prompt]).catch(() => {});
  const revisionId = await newVersion(prompt, 1, title);
  await pool.query(`UPDATE "prompt" SET "status" = 'submitted', "visibility" = 'public', "updated_at" = now() WHERE "id" = $1`, [prompt]);
  await pool.query(`UPDATE "prompt_revision" SET "state" = 'submitted', "submitted_at" = now(), "updated_at" = now() WHERE "id" = $1`, [revisionId]);
  return { promptId: prompt, revisionId };
}

async function newVersion(promptId: string, version: number, title: string) {
  const revision = (await pool.query(
    `INSERT INTO "prompt_revision" ("id", "prompt_id", "version", "title", "summary", "content_hash", "updated_at")
     VALUES (uuidv7(), $1, $2, $3, 'A summary', $4, now()) RETURNING "id"`,
    [promptId, version, title, `${tag}-hash-${title}-${version}`],
  )).rows[0].id as string;
  await pool.query(`INSERT INTO "prompt_revision_body" ("revision_id", "body") VALUES ($1, $2)`, [revision, `body of ${title} v${version}\nsecond line`]);
  return revision;
}

const submit = (revisionId: string) =>
  pool.query(`UPDATE "prompt_revision" SET "state" = 'submitted', "submitted_at" = now(), "updated_at" = now() WHERE "id" = $1`, [revisionId]);

/** The submission time a reviewer's page would carry for this version (what each decision is bound to). */
const when = async (revisionId: string) =>
  ((await pool.query(`SELECT "submitted_at" FROM "prompt_revision" WHERE "id" = $1`, [revisionId])).rows[0]?.submitted_at as Date | undefined) ?? new Date();

/** Every queue row for a filter, following the cursor, so a busy test branch with older rows cannot hide this run's fixtures. */
async function queueAll(filters: Parameters<typeof review.listQueue>[0]) {
  const rows: Awaited<ReturnType<typeof review.listQueue>>["rows"] = [];
  let cursor = filters.after;
  for (let page = 0; page < 200; page += 1) {
    const result = await review.listQueue({ ...filters, after: cursor });
    rows.push(...result.rows);
    if (!result.next) break;
    cursor = result.next;
  }
  return rows;
}

/** The reason a call fails, as a fixed key, or "" when it works. */
const refusal = (promise: Promise<unknown>) => promise.then(() => "", (error: unknown) => reviewErrorKey(error) ?? String((error as Error).message));
const stateOf = async (revisionId: string) => (await pool.query(`SELECT "state"::text AS s FROM "prompt_revision" WHERE "id" = $1`, [revisionId])).rows[0].s as string;
const statusOf = async (promptId: string) => (await pool.query(`SELECT "status"::text AS s, "published_revision_id" AS live FROM "prompt" WHERE "id" = $1`, [promptId])).rows[0] as { s: string; live: string | null };

before(async () => {
  for (const id of Object.values(U)) {
    await pool.query(
      `INSERT INTO "user" ("id", "name", "email", "email_verified", "role", "banned", "created_at", "updated_at")
       VALUES ($1, $1, $2, true, $3, $4, now(), now())`,
      [id, `${id}@review-test.invalid`, roleOf[id] ?? "user", id === U.banned],
    );
  }
  await pool.query(`INSERT INTO "profile" ("user_id", "handle", "display_name", "updated_at") VALUES ($1, $2, 'Owner', now())`, [U.owner, `o${tag}`.slice(0, 20)]);
});

after(async () => {
  const prompts = (await pool.query(`SELECT "id" FROM "prompt" WHERE "owner_id" = ANY($1)`, [Object.values(U)])).rows.map((row) => row.id);
  await pool.query(`DELETE FROM "prompt" WHERE "id" = ANY($1)`, [prompts]).catch(() => {});
  await pool.query(`DELETE FROM "user" WHERE "id" = ANY($1)`, [Object.values(U)]).catch(() => {});
  await pool.end();
  await db.$disconnect();
});

describe("the queue", () => {
  it("lists waiting versions oldest first and pages with a cursor", async () => {
    const first = await submitted(U.owner, "Queue First");
    await new Promise((resolve) => setTimeout(resolve, 20));
    const second = await submitted(U.owner, "Queue Second");
    const rows = await queueAll(parseQueueFilters({}));
    const all = rows.map((row) => row.revisionId);
    assert.ok(all.includes(first.revisionId) && all.includes(second.revisionId), "both fixtures are found across pages");
    assert.ok(all.indexOf(first.revisionId) < all.indexOf(second.revisionId), "oldest first");
    const firstRow = rows.find((row) => row.revisionId === first.revisionId)!;
    const after = await queueAll({ ...parseQueueFilters({}), after: { at: firstRow.submittedAt!.toISOString(), id: firstRow.revisionId } });
    assert.ok(!after.some((row) => row.revisionId === first.revisionId), "the cursor skips what was already shown");
    assert.ok(after.some((row) => row.revisionId === second.revisionId));
    await pool.query(`UPDATE "prompt_revision" SET "state" = 'editing', "submitted_at" = NULL WHERE "id" = ANY($1)`, [[first.revisionId, second.revisionId]]).catch(() => {});
  });

  it("filters new prompts from updates", async () => {
    const fresh = await submitted(U.owner, "Filter New");
    const rows = await queueAll({ ...parseQueueFilters({}), kind: "new" });
    assert.ok(rows.some((row) => row.revisionId === fresh.revisionId && !row.isUpdate));
    assert.ok((await queueAll({ ...parseQueueFilters({}), kind: "update" })).every((row) => row.isUpdate));
  });

  it("reports an owner who is banned", async () => {
    await pool.query(`UPDATE "user" SET "banned" = true WHERE "id" = $1`, [U.plain]);
    const mine = await submitted(U.plain, "Banned Owner");
    const row = (await queueAll(parseQueueFilters({}))).find((r) => r.revisionId === mine.revisionId);
    assert.equal(row?.ownerBanned, true);
    await pool.query(`UPDATE "user" SET "banned" = false WHERE "id" = $1`, [U.plain]);
  });
});

describe("opening a version", () => {
  it("shows details without the prompt text, and the text only through the audited read", async () => {
    const made = await submitted(U.owner, "Open Me");
    const detail = await review.getDetail(made.revisionId);
    assert.equal(detail?.title, "Open Me");
    assert.ok(!JSON.stringify(detail).includes("second line"));
    const before = (await pool.query(`SELECT count(*)::int n FROM "audit_log" WHERE "action" = 'revision.body_view' AND "target_id" = $1`, [made.revisionId])).rows[0].n;
    const parts = await review.readBodies(made.revisionId, U.reviewer);
    assert.ok(parts[0].body.includes("second line"));
    const audit = await pool.query(`SELECT "actor_id" FROM "audit_log" WHERE "action" = 'revision.body_view' AND "target_id" = $1`, [made.revisionId]);
    assert.equal(audit.rowCount, before + 1);
    assert.equal(audit.rows[audit.rows.length - 1].actor_id, U.reviewer);
  });

  it("refuses the text to a member and a banned reviewer, with no audit row", async () => {
    const made = await submitted(U.owner, "Closed Text");
    for (const who of [U.plain, U.banned]) await assert.rejects(review.readBodies(made.revisionId, who), /prompy_admin_not_staff/);
    assert.equal((await pool.query(`SELECT 1 FROM "audit_log" WHERE "action" = 'revision.body_view' AND "target_id" = $1`, [made.revisionId])).rowCount, 0);
  });

  it("finds a copy by identical text hash, in any state", async () => {
    const a = await submitted(U.owner, "Copy A");
    const otherPrompt = (await pool.query(
      `INSERT INTO "prompt" ("id", "slug", "owner_id", "updated_at") VALUES (uuidv7(), $1, $2, now()) RETURNING "id"`,
      [`${tag}-copy-b`, U.plain],
    )).rows[0].id as string;
    await newVersion(otherPrompt, 1, "Copy A"); // same title and version give the same hash
    const context = await review.getReviewContext((await review.getDetail(a.revisionId))!);
    assert.equal(context.duplicates.length, 1);
    assert.equal(context.duplicates[0].slug, `${tag}-copy-b`);
    assert.ok(context.creator && context.creator.allPrompts >= 1);
  });
});

describe("decisions", () => {
  it("approves a new prompt, publishes it, leaves the queue, and refuses a second decision as stale", async () => {
    const made = await submitted(U.owner, "Approve New");
    assert.equal(await review.approveRevision({ revisionId: made.revisionId, submittedAt: await when(made.revisionId), reviewerId: U.reviewer, note: "Nice." }), "published");
    assert.equal((await statusOf(made.promptId)).s, "published");
    assert.equal((await statusOf(made.promptId)).live, made.revisionId);
    assert.ok(!(await queueAll(parseQueueFilters({}))).some((row) => row.revisionId === made.revisionId));
    const audit = await pool.query(`SELECT "actor_id" FROM "audit_log" WHERE "action" LIKE 'review.%' AND "target_id" = $1`, [made.revisionId]);
    assert.ok(audit.rows.length >= 1 && audit.rows.every((row) => row.actor_id === U.reviewer));
    assert.equal(await refusal(review.approveRevision({ revisionId: made.revisionId, submittedAt: await when(made.revisionId), reviewerId: U.admin, note: null })), "review_stale");
    assert.equal(await refusal(review.rejectRevision({ revisionId: made.revisionId, submittedAt: await when(made.revisionId), reviewerId: U.admin, note: "late", internalNote: null })), "review_stale");
  });

  it("refuses a decision made on an older submission, and leaves the version waiting", async () => {
    const made = await submitted(U.owner, "Bound Decision");
    const seen = await when(made.revisionId);
    const older = new Date(seen.getTime() - 60_000);
    assert.equal(await refusal(review.approveRevision({ revisionId: made.revisionId, reviewerId: U.reviewer, note: null, submittedAt: older })), "review_stale");
    assert.equal(await refusal(review.requestChanges({ revisionId: made.revisionId, reviewerId: U.reviewer, note: "x", internalNote: null, submittedAt: older })), "review_stale");
    assert.equal(await refusal(review.rejectRevision({ revisionId: made.revisionId, reviewerId: U.reviewer, note: "x", internalNote: null, submittedAt: older })), "review_stale");
    assert.equal(await stateOf(made.revisionId), "submitted");
    assert.equal((await statusOf(made.promptId)).live, null, "nothing was published");
    assert.equal((await pool.query(`SELECT 1 FROM "review_decision" WHERE "revision_id" = $1`, [made.revisionId])).rowCount, 0, "no decision was recorded");
    // A page loaded for this submission (the current time) still works.
    assert.equal(await review.approveRevision({ revisionId: made.revisionId, reviewerId: U.reviewer, note: null, submittedAt: seen }), "published");
  });

  it("approves an archived owner's update without publishing it again", async () => {
    const made = await submitted(U.owner, "Archived Owner");
    await review.approveRevision({ revisionId: made.revisionId, reviewerId: U.admin, note: null, submittedAt: await when(made.revisionId) });
    await pool.query(`UPDATE "prompt" SET "status" = 'archived', "archived_at" = now() WHERE "id" = $1`, [made.promptId]);
    const v2 = await newVersion(made.promptId, 2, "Archived Owner");
    await submit(v2);
    assert.equal((await review.getDetail(v2))?.promptStatus, "archived");
    assert.equal(await review.approveRevision({ revisionId: v2, reviewerId: U.superadmin, note: null, submittedAt: await when(v2) }), "archived");
    assert.equal((await statusOf(made.promptId)).s, "archived");
  });

  it("approves an update: the new version goes live and the old one is replaced", async () => {
    const made = await submitted(U.owner, "Update Me");
    await review.approveRevision({ revisionId: made.revisionId, submittedAt: await when(made.revisionId), reviewerId: U.admin, note: null });
    const v2 = await newVersion(made.promptId, 2, "Update Me");
    await submit(v2);
    const detail = await review.getDetail(v2);
    assert.equal(detail?.isUpdate, true);
    assert.equal(detail?.liveRevisionId, made.revisionId);
    await review.approveRevision({ revisionId: v2, submittedAt: await when(v2), reviewerId: U.superadmin, note: null });
    const state = await statusOf(made.promptId);
    assert.equal(state.live, v2);
    assert.equal(await stateOf(made.revisionId), "superseded");
  });

  it("sends a version back with a required note, then publishes it once resubmitted", async () => {
    const made = await submitted(U.owner, "Send Back");
    assert.equal(await refusal(review.requestChanges({ revisionId: made.revisionId, submittedAt: await when(made.revisionId), reviewerId: U.reviewer, note: "   ", internalNote: null })), "review_note_required");
    assert.equal(await refusal(review.requestChanges({ revisionId: made.revisionId, submittedAt: await when(made.revisionId), reviewerId: U.reviewer, note: "x".repeat(2001), internalNote: null })), "review_note_too_long");
    assert.equal(await stateOf(made.revisionId), "submitted", "refused calls changed nothing");
    await review.requestChanges({ revisionId: made.revisionId, submittedAt: await when(made.revisionId), reviewerId: U.reviewer, note: "Add an example.", internalNote: "check hub" });
    assert.equal(await stateOf(made.revisionId), "changes_requested");
    assert.ok(!(await queueAll(parseQueueFilters({}))).some((row) => row.revisionId === made.revisionId));
    await pool.query(`UPDATE "prompt" SET "status" = 'submitted' WHERE "id" = $1`, [made.promptId]);
    await submit(made.revisionId);
    await review.approveRevision({ revisionId: made.revisionId, submittedAt: await when(made.revisionId), reviewerId: U.reviewer, note: null });
    assert.equal((await statusOf(made.promptId)).s, "published");
    const context = await review.getReviewContext((await review.getDetail(made.revisionId))!);
    assert.deepEqual(context.history.map((row) => row.decision).sort(), ["approve", "request_changes"]);
  });

  it("rejects for good, needing a note", async () => {
    const made = await submitted(U.owner, "Reject Me");
    assert.equal(await refusal(review.rejectRevision({ revisionId: made.revisionId, submittedAt: await when(made.revisionId), reviewerId: U.reviewer, note: "", internalNote: null })), "review_note_required");
    await review.rejectRevision({ revisionId: made.revisionId, submittedAt: await when(made.revisionId), reviewerId: U.reviewer, note: "Spam.", internalNote: null });
    assert.equal(await stateOf(made.revisionId), "rejected");
    assert.equal(await refusal(review.approveRevision({ revisionId: made.revisionId, submittedAt: await when(made.revisionId), reviewerId: U.admin, note: null })), "review_stale");
  });

  it("refuses a member, a banned reviewer and the prompt's own owner, changing nothing", async () => {
    const made = await submitted(U.selfRev, "Own Prompt");
    for (const [who, expected] of [[U.plain, "review_not_staff"], [U.banned, "review_not_staff"], [U.selfRev, "review_self"]] as const) {
      assert.equal(await refusal(review.approveRevision({ revisionId: made.revisionId, submittedAt: await when(made.revisionId), reviewerId: who, note: null })), expected, who);
      assert.equal(await refusal(review.requestChanges({ revisionId: made.revisionId, submittedAt: await when(made.revisionId), reviewerId: who, note: "no", internalNote: null })), expected, who);
      assert.equal(await refusal(review.rejectRevision({ revisionId: made.revisionId, submittedAt: await when(made.revisionId), reviewerId: who, note: "no", internalNote: null })), expected, who);
    }
    assert.equal(await stateOf(made.revisionId), "submitted");
  });

  it("lets an admin and the superadmin decide their own prompt, and marks the audit entry", async () => {
    for (const who of [U.admin, U.superadmin]) {
      const made = await submitted(who, `Own by ${who.slice(-3)}`);
      await review.approveRevision({ revisionId: made.revisionId, submittedAt: await when(made.revisionId), reviewerId: who, note: null });
      assert.equal(await stateOf(made.revisionId), "approved", who);
      const mark = (await pool.query(`SELECT "data" FROM "audit_log" WHERE "action" = 'review.approve' AND "target_id" = $1`, [made.revisionId])).rows[0];
      assert.equal(mark.data.ownPrompt, true, who);
    }
    const other = await submitted(U.owner, "Someone else's");
    await review.approveRevision({ revisionId: other.revisionId, submittedAt: await when(other.revisionId), reviewerId: U.admin, note: null });
    const plain = (await pool.query(`SELECT "data" FROM "audit_log" WHERE "action" = 'review.approve' AND "target_id" = $1`, [other.revisionId])).rows[0];
    assert.equal(plain.data.ownPrompt, undefined);
  });

  it("reports a version that does not exist", async () => {
    assert.equal(await refusal(review.approveRevision({ revisionId: "00000000-0000-4000-8000-000000000000", submittedAt: await when("00000000-0000-4000-8000-000000000000"), reviewerId: U.reviewer, note: null })), "review_not_found");
  });
});
