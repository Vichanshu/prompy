/**
 * The Jobs page's data through the same server code, against a Neon TEST branch (never
 * production). Run: DATABASE_URL=<test branch> npm run test:db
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
const jobs = await import("@/lib/server/jobs");
const { parseJobFilters, missedState } = await import("@/lib/jobs/rules");

const pool = new pg.Pool({ connectionString: process.env.FIXTURE_DATABASE_URL ?? url, max: 2 });
const tag = `jt${Date.now().toString(36)}`;
const NAME = `test-${tag}`;
const DAY = "2020-03-05"; // far in the past, so the filters pick out only these rows
const insert = (trigger: string, startedAt: string, status: string, finishedAt: string | null, counts: object = {}, error: string | null = null, name = NAME) =>
  pool.query(`INSERT INTO "cron_run" ("job_name", "trigger", "started_at", "finished_at", "status", "counts", "error") VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING "id"`, [name, trigger, startedAt, finishedAt, status, counts, error]).then((r) => r.rows[0].id as string);
const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
const ids: Record<string, string> = {};

before(async () => {
  ids.ok = await insert("vercel-cron", `${DAY}T00:30:00Z`, "ok", `${DAY}T00:30:05Z`, { claimed: 3, done: 3, pending: 0, prunedRuns: 1 });
  ids.partial = await insert("admin", `${DAY}T01:00:00Z`, "partial", `${DAY}T01:00:40Z`, { claimed: 64, done: 60, failed: 4, budgetReached: true });
  ids.failed = await insert("script", `${DAY}T02:00:00Z`, "failed", `${DAY}T02:00:01Z`, {}, "unexpected TypeError");
  ids.stuck = await insert("vercel-cron", `${DAY}T03:00:00Z`, "running", null);
});

after(async () => {
  await pool.query(`DELETE FROM "cron_run" WHERE "job_name" LIKE $1`, [`test-${tag}%`]).catch(() => {});
  await pool.end();
  await db.$disconnect();
});

describe("run history", () => {
  const day = (extra: Record<string, string> = {}) => parseJobFilters({ from: DAY, to: DAY, ...extra });
  it("lists runs newest first, with the state a person sees", async () => {
    const { rows } = await jobs.listRuns(day());
    const mine = rows.filter((r) => r.jobName === NAME);
    assert.deepEqual(mine.map((r) => r.state), ["did_not_finish", "failed", "partial", "ok"]);
    assert.deepEqual(mine.map((r) => r.trigger), ["vercel-cron", "script", "admin", "vercel-cron"]);
    assert.equal(mine[3].durationMs, 5000);
  });
  it("filters by trigger, state and date", async () => {
    assert.deepEqual((await jobs.listRuns(day({ trigger: "admin" }))).rows.filter((r) => r.jobName === NAME).map((r) => r.runId), [ids.partial]);
    assert.deepEqual((await jobs.listRuns(day({ state: "did_not_finish" }))).rows.filter((r) => r.jobName === NAME).map((r) => r.runId), [ids.stuck]);
    assert.deepEqual((await jobs.listRuns(day({ state: "running" }))).rows.filter((r) => r.jobName === NAME), []);
    assert.equal((await jobs.listRuns(parseJobFilters({ from: "2020-03-06", to: "2020-03-06" }))).rows.filter((r) => r.jobName === NAME).length, 0);
  });
  it("shows one run with its counts and error, and nothing for an unknown id", async () => {
    const run = await jobs.getRun(ids.partial);
    assert.deepEqual(run?.counts, { claimed: 64, done: 60, failed: 4, budgetReached: true });
    assert.equal((await jobs.getRun(ids.failed))?.error, "unexpected TypeError");
    assert.equal(await jobs.getRun("0197f1a0-0000-7000-8000-00000000dead"), null);
  });
});

describe("the missed-run badge, from real rows", () => {
  const state = async (name: string) => {
    const s = await jobs.jobSummary(name);
    return missedState(s.lastScheduledFinished, s.firstScheduled, new Date()).state;
  };
  it("is neutral with no scheduled run, fine at 25 hours, missed at 27", async () => {
    assert.equal(await state(`${NAME}-none`), "none");
    await insert("admin", hoursAgo(1), "ok", hoursAgo(1), {}, null, `${NAME}-none`);
    assert.equal(await state(`${NAME}-none`), "none", "a manual run does not count");

    await insert("vercel-cron", hoursAgo(25), "ok", hoursAgo(25), {}, null, `${NAME}-a`);
    assert.equal(await state(`${NAME}-a`), "ok");
    await insert("vercel-cron", hoursAgo(27), "partial", hoursAgo(27), {}, null, `${NAME}-b`);
    assert.equal(await state(`${NAME}-b`), "missed", "a partial run counts as having run, 27 hours ago");
    await insert("vercel-cron", hoursAgo(27), "ok", hoursAgo(27), {}, null, `${NAME}-c`);
    await insert("admin", hoursAgo(1), "ok", hoursAgo(1), {}, null, `${NAME}-c`);
    assert.equal(await state(`${NAME}-c`), "missed", "a manual run cannot hide a missed schedule");
  });
  it("counts a scheduled run that failed or never finished as not having run", async () => {
    await insert("vercel-cron", hoursAgo(30), "failed", hoursAgo(30), {}, "unexpected Error", `${NAME}-d`);
    assert.equal(await state(`${NAME}-d`), "missed");
    await insert("vercel-cron", hoursAgo(2), "failed", hoursAgo(2), {}, "unexpected Error", `${NAME}-e`);
    assert.equal(await state(`${NAME}-e`), "ok", "recently started: give the next run time");
    const summary = await jobs.jobSummary(`${NAME}-e`);
    assert.equal(summary.lastScheduledFinished, null);
    assert.equal(summary.latest?.state, "failed");
  });
});

describe("the queue overview", () => {
  it("counts jobs by kind and state without payloads or errors", async () => {
    const kind = `test.${tag}`;
    await pool.query(`INSERT INTO "job_outbox" ("id", "kind", "payload", "status", "attempts", "last_error") VALUES (uuidv7(), $1, '{"secret":"x"}', 'pending', 0, NULL), (uuidv7(), $1, '{"secret":"y"}', 'failed', 3, 'embedding http 500')`, [kind]);
    try {
      const rows = (await jobs.queueOverview()).filter((r) => r.kind === kind);
      assert.deepEqual(rows.map((r) => [r.status, r.jobs, r.maxAttempts]).sort(), [["failed", 1, 3], ["pending", 1, 0]]);
      assert.ok(rows.find((r) => r.status === "pending")?.nextRunAfter);
      assert.ok(!JSON.stringify(rows).match(/secret|embedding http/), "no payload or error text");
    } finally {
      await pool.query(`DELETE FROM "job_outbox" WHERE "kind" = $1`, [kind]);
    }
  });
});
