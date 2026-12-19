/**
 * Test records and the Reviewed / Tested labels through the same server code the pages
 * call, against a Neon TEST branch (never production). Run: DATABASE_URL=<test branch> npm run test:db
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
const tests = await import("@/lib/server/tests");
const { testErrorKey, dayText } = await import("@/lib/labels/rules");

const pool = new pg.Pool({ connectionString: process.env.FIXTURE_DATABASE_URL ?? url, max: 3 });
const tag = `tr${Date.now().toString(36)}`;
const U = { owner: `${tag}-owner`, reviewer: `${tag}-rev`, admin: `${tag}-adm`, plain: `${tag}-plain` };
const roleOf: Record<string, string> = { [U.reviewer]: "reviewer", [U.admin]: "admin" };
const handle = (id: string) => `h${tag}${id.slice(-3)}`.replace(/[^a-z0-9]/gi, "").toLowerCase().slice(0, 20);
const today = dayText(new Date());
const P: Record<string, string> = {};
const REV: Record<string, string> = {};
const refusal = (promise: Promise<unknown>) => promise.then(() => "", (error: unknown) => testErrorKey(error) ?? String((error as Error).message));
/** The submission time a tester's page would carry for this version right now. */
const tokenOf = async (revision: string) => (await pool.query(`SELECT "submitted_at" FROM "prompt_revision" WHERE "id" = $1`, [revision])).rows[0].submitted_at as Date;
const record = async (revision: string, model: string, outcome: "pass" | "fail", over: Partial<{ actorId: string; testedOn: string; notes: string; submittedAt: Date }> = {}) =>
  tests.recordTest({ actorId: over.actorId ?? U.reviewer, revisionId: revision, submittedAt: over.submittedAt ?? (await tokenOf(revision)), model, testedOn: over.testedOn ?? today, outcome, notes: over.notes ?? "" });
const labels = async (label: string) => (await tests.labelsForPrompt(P[label])).find((l) => l.revisionId === REV[label])!;

async function make(label: string, state: "editing" | "submitted" | "approved") {
  const id = (await pool.query(`INSERT INTO "prompt" ("id", "slug", "owner_id", "updated_at") VALUES (uuidv7(), $1, $2, now()) RETURNING "id"`, [`${tag}-${label}`, label === "mine" ? U.reviewer : U.owner])).rows[0].id as string;
  const rev = (await pool.query(`INSERT INTO "prompt_revision" ("id", "prompt_id", "version", "title", "summary", "content_hash", "updated_at") VALUES (uuidv7(), $1, 1, $2, 's', $3, now()) RETURNING "id"`, [id, label, `${tag}-h-${label}`])).rows[0].id as string;
  P[label] = id; REV[label] = rev;
  if (state === "editing") return;
  await pool.query(`UPDATE "prompt" SET "status" = 'submitted', "visibility" = 'public' WHERE "id" = $1`, [id]);
  await pool.query(`UPDATE "prompt_revision" SET "state" = 'submitted', "submitted_at" = now() WHERE "id" = $1`, [rev]);
  if (state === "approved") await pool.query(`SELECT "prompy_review_approve"($1, $2, NULL)`, [rev, U.admin]);
}

before(async () => {
  for (const id of Object.values(U)) {
    await pool.query(`INSERT INTO "user" ("id", "name", "email", "email_verified", "role", "created_at", "updated_at") VALUES ($1, $1, $2, true, $3, now(), now())`, [id, `${id}@tests-test.invalid`, roleOf[id] ?? "user"]);
    await pool.query(`INSERT INTO "profile" ("user_id", "handle", "display_name", "updated_at") VALUES ($1, $2, $1, now())`, [id, handle(id)]);
  }
  await make("approved", "approved"); await make("waiting", "submitted"); await make("draft", "editing"); await make("mine", "submitted"); await make("flip", "approved"); await make("again", "submitted"); await make("twice", "submitted");
});

after(async () => {
  const owned = (await pool.query(`SELECT "id" FROM "prompt" WHERE "owner_id" LIKE $1`, [`${tag}%`])).rows.map((row) => row.id);
  await pool.query(`DELETE FROM "audit_log" WHERE "target_id" = ANY($1)`, [Object.values(REV)]).catch(() => {});
  await pool.query(`DELETE FROM "prompt" WHERE "id" = ANY($1)`, [owned]).catch(() => {});
  await pool.query(`DELETE FROM "user" WHERE "id" LIKE $1`, [`${tag}%`]).catch(() => {});
  await pool.end();
  await db.$disconnect();
});

describe("labels follow the records", () => {
  it("starts reviewed (an approving decision) and not tested", async () => {
    assert.deepEqual({ reviewed: (await labels("approved")).reviewed, tested: (await labels("approved")).tested }, { reviewed: true, tested: false });
    assert.equal((await labels("waiting")).reviewed, false);
  });
  it("a pass with a model and a day makes the version tested", async () => {
    const id = await record(REV.approved, "Claude Opus", "pass", { notes: "  Worked well.  " });
    assert.match(id, /^[0-9a-f-]{36}$/);
    const l = await labels("approved");
    assert.equal(l.tested, true);
    assert.equal(l.passes, 1);
  });
  it("a fail alone does not", async () => {
    await record(REV.waiting, "GPT", "fail");
    const l = await labels("waiting");
    assert.deepEqual({ tested: l.tested, fails: l.fails }, { tested: false, fails: 1 });
  });
  it("a newer fail for the same model takes the label away; another model's pass keeps it", async () => {
    await record(REV.flip, "Gemini", "pass");
    assert.equal((await labels("flip")).tested, true);
    await record(REV.flip, "  gemini ", "fail");
    assert.equal((await labels("flip")).tested, false);
    await record(REV.flip, "Claude", "pass");
    assert.equal((await labels("flip")).tested, true);
    await record(REV.flip, "Gemini", "pass");
    assert.equal((await labels("flip")).tested, true);
  });
});

describe("records", () => {
  it("keep who tested, when and the notes, newest first, and are audited", async () => {
    const list = await tests.testsForPrompt(P.approved);
    assert.equal(list.length, 1);
    assert.deepEqual({ model: list[0].model, outcome: list[0].outcome, testedOn: list[0].testedOn, notes: list[0].notes, tester: list[0].testerHandle }, { model: "Claude Opus", outcome: "pass", testedOn: today, notes: "Worked well.", tester: handle(U.reviewer) });
    const flips = await tests.testsForPrompt(P.flip);
    assert.equal(flips.length, 4);
    const times = flips.map((t) => t.createdAt.getTime());
    assert.deepEqual(times, [...times].sort((a, b) => b - a));
    const audit = (await pool.query(`SELECT "actor_id", "data" FROM "audit_log" WHERE "action" = 'revision.test_record' AND "target_id" = $1`, [REV.approved])).rows;
    assert.equal(audit.length, 1);
    assert.equal(audit[0].actor_id, U.reviewer);
    assert.equal(audit[0].data.outcome, "pass");
  });
  it("cannot be edited, but the tester may be cleared when an account is deleted", async () => {
    const id = (await pool.query(`SELECT "id" FROM "revision_test" WHERE "revision_id" = $1`, [REV.approved])).rows[0].id;
    await assert.rejects(pool.query(`UPDATE "revision_test" SET "outcome" = 'fail' WHERE "id" = $1`, [id]), /append-only/);
    await assert.rejects(pool.query(`UPDATE "revision_test" SET "model_name" = 'other' WHERE "id" = $1`, [id]), /append-only/);
    assert.equal((await labels("approved")).tested, true);
  });
});

describe("refusals", () => {
  it("a future day, a day before the version existed, or no day", async () => {
    const tomorrow = dayText(new Date(Date.now() + 36 * 3_600_000));
    assert.equal(await refusal(record(REV.waiting, "GPT", "pass", { testedOn: tomorrow })), "test_future");
    assert.equal(await refusal(record(REV.waiting, "GPT", "pass", { testedOn: "2020-01-01" })), "test_date");
  });
  it("a blank or over-long model, over-long notes, and an outcome that is not pass or fail", async () => {
    assert.equal(await refusal(record(REV.waiting, "   ", "pass")), "test_model");
    assert.equal(await refusal(record(REV.waiting, "m".repeat(81), "pass")), "test_model");
    assert.equal(await refusal(record(REV.waiting, "GPT", "pass", { notes: "n".repeat(1001) })), "test_notes");
    assert.equal(await refusal(record(REV.waiting, "GPT", "maybe" as "pass")), "test_outcome");
  });
  it("people who are not staff, the owner's own prompt, a draft version, an unknown version", async () => {
    assert.match(await refusal(record(REV.waiting, "GPT", "pass", { actorId: U.plain })), /prompy_admin_not_staff/);
    assert.equal(await refusal(record(REV.mine, "GPT", "pass")), "test_self");
    // An admin may record a run on their own prompt, and the entry says so.
    await pool.query(`UPDATE "prompt" SET "owner_id" = $2 WHERE "id" = $1`, [P.mine, U.admin]);
    try {
      assert.equal(await refusal(record(REV.mine, "GPT", "pass", { actorId: U.reviewer })), "", "someone else records as before");
      await record(REV.mine, "Claude", "pass", { actorId: U.admin });
      const mark = (await pool.query(`SELECT "data" FROM "audit_log" WHERE "action" = 'revision.test_record' AND "actor_id" = $1 AND "target_id" = $2 ORDER BY "id" DESC LIMIT 1`, [U.admin, REV.mine])).rows[0];
      assert.equal(mark.data.ownPrompt, true);
    } finally {
      await pool.query(`UPDATE "prompt" SET "owner_id" = $2 WHERE "id" = $1`, [P.mine, U.reviewer]);
      await pool.query(`DELETE FROM "revision_test" WHERE "revision_id" = $1`, [REV.mine]).catch(() => undefined);
    }
    assert.equal(await refusal(record(REV.draft, "GPT", "pass")), "test_state");
    assert.equal(await refusal(tests.recordTest({ actorId: U.reviewer, revisionId: "00000000-0000-7000-8000-000000000000", submittedAt: new Date(), model: "GPT", testedOn: today, outcome: "pass", notes: "" })), "test_not_found");
  });
  it("leaves nothing behind when refused", async () => {
    assert.equal((await tests.testsForPrompt(P.draft)).length, 0);
    assert.equal((await tests.testsForPrompt(P.mine)).length, 0);
    assert.equal((await tests.testsForPrompt(P.waiting)).length, 1);
  });
});

describe("bound to the submission", () => {
  it("refuses a result recorded against a submission the page did not show", async () => {
    const before = await tokenOf(REV.again);
    const old = new Date(before.getTime() - 60_000);
    assert.equal(await refusal(record(REV.again, "GPT", "pass", { submittedAt: old })), "test_stale");
    assert.equal((await tests.testsForPrompt(P.again)).length, 0);
    assert.equal((await labels("again")).tested, false);
  });
  it("a version withdrawn, edited and submitted again starts untested, and an earlier pass does not count", async () => {
    const first = await tokenOf(REV.again);
    await record(REV.again, "Claude", "pass");
    assert.equal((await labels("again")).tested, true);

    // The owner withdraws it, changes the text and submits it again: same id, new submission time.
    await pool.query(`UPDATE "prompt_revision" SET "state" = 'editing', "submitted_at" = NULL WHERE "id" = $1`, [REV.again]);
    await pool.query(`UPDATE "prompt_revision" SET "content_hash" = $2 WHERE "id" = $1`, [REV.again, `${tag}-changed`]);
    await new Promise((resolve) => setTimeout(resolve, 15));
    await pool.query(`UPDATE "prompt_revision" SET "state" = 'submitted', "submitted_at" = now() WHERE "id" = $1`, [REV.again]);

    const l = await labels("again");
    assert.deepEqual({ tested: l.tested, passes: l.passes, earlier: l.earlierRecords }, { tested: false, passes: 0, earlier: 1 });
    const list = await tests.testsForPrompt(P.again);
    assert.deepEqual(list.map((t) => t.isCurrent), [false]);

    // A form opened before the resubmission is refused; one opened after it works and makes the label.
    assert.equal(await refusal(record(REV.again, "Claude", "pass", { submittedAt: first })), "test_stale");
    await record(REV.again, "Claude", "pass");
    const after = await labels("again");
    assert.deepEqual({ tested: after.tested, passes: after.passes, earlier: after.earlierRecords }, { tested: true, passes: 1, earlier: 1 });
    assert.deepEqual((await tests.testsForPrompt(P.again)).map((t) => t.isCurrent).sort(), [false, true]);
  });
  it("a version that is not submitted has no token to record against", async () => {
    assert.equal(await refusal(tests.recordTest({ actorId: U.reviewer, revisionId: REV.draft, submittedAt: new Date(), model: "GPT", testedOn: today, outcome: "pass", notes: "" })), "test_state");
  });
});

describe("a double submit", () => {
  it("adds one record and one audit entry, and returns the same id", async () => {
    const [a, b] = await Promise.all([record(REV.twice, "GPT", "pass", { notes: "Same." }), record(REV.twice, "gpt", "pass", { notes: "Same." })]);
    assert.equal(a, b);
    assert.equal((await tests.testsForPrompt(P.twice)).length, 1);
    assert.equal((await pool.query(`SELECT count(*)::int AS n FROM "audit_log" WHERE "action" = 'revision.test_record' AND "target_id" = $1`, [REV.twice])).rows[0].n, 1);
  });
  it("only the newest record is merged: pass, fail, pass is three records and ends Tested", async () => {
    await record(REV.twice, "Llama", "pass");
    await record(REV.twice, "Llama", "fail");
    await record(REV.twice, "Llama", "pass");
    const llama = (await tests.testsForPrompt(P.twice)).filter((t) => t.model === "Llama");
    assert.deepEqual(llama.map((t) => t.outcome).sort(), ["fail", "pass", "pass"]);
    assert.equal((await labels("twice")).tested, true);
  });
  it("a different result on the same version is a new record", async () => {
    const before = (await tests.testsForPrompt(P.twice)).length;
    await record(REV.twice, "GPT", "fail", { notes: "Same." });
    assert.equal((await tests.testsForPrompt(P.twice)).length, before + 1);
  });
});
