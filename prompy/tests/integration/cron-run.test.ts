// Needs a migrated database (a Neon TEST branch, never production). Checks the cron run log
// (issue #51): the table's rules, start and finish, retention, the admin views, and that the
// route records its runs and a logging failure never breaks them.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ quiet: true });
if (!process.env.DATABASE_URL || /ep-curly-mode/.test(process.env.DATABASE_URL)) throw new Error("Set DATABASE_URL to a Neon TEST branch.");

const run = randomBytes(4).toString("hex");
const SECRET = `cron-${randomBytes(20).toString("hex")}`;
process.env.CRON_SECRET = SECRET;
process.env.SEARCH_ADMIN_SECRET = `admin-${randomBytes(20).toString("hex")}`;
process.env.SEARCH_SEMANTIC = "off";

const { db } = await import("@/lib/db");
const cron = await import("@/lib/server/cron-run");
const route = await import("@/app/api/internal/search-index/route");
const job = `test-${run}`;

const rows = (name: string) => db.$queryRaw<Record<string, unknown>[]>`SELECT * FROM "cron_run" WHERE "job_name" = ${name} ORDER BY "started_at"`;
const get = (secret?: string) => new Request("https://example.test/api/internal/search-index", { headers: secret ? { authorization: `Bearer ${secret}` } : {} });

after(async () => {
  await db.$executeRaw`DELETE FROM "cron_run" WHERE "job_name" LIKE ${`test-${run}%`}`;
  await db.$disconnect();
});

describe("start and finish", () => {
  it("records a run with counts, and finishing twice changes nothing", async () => {
    const id = await cron.startCronRun(job, "script");
    assert.ok(id);
    assert.equal((await rows(job))[0].status, "running");
    await cron.finishCronRun(id, { claimed: 5, done: 4, retried: 1, failed: 0, budgetReached: false }, undefined, { pending: 2 });
    const [finished] = await rows(job);
    assert.deepEqual([finished.status, finished.trigger], ["ok", "script"]);
    assert.deepEqual(finished.counts, { claimed: 5, done: 4, retried: 1, failed: 0, budgetReached: false, pending: 2 });
    assert.ok(finished.finished_at);
    await cron.finishCronRun(id, { claimed: 99, done: 0, retried: 0, failed: 9, budgetReached: true });
    assert.equal((await rows(job))[0].status, "ok", "already finished");
  });

  it("marks partial and failed, and stores a short reason without the error's text", async () => {
    const partial = await cron.startCronRun(`${job}-p`, "admin");
    await cron.finishCronRun(partial, { claimed: 3, done: 2, retried: 0, failed: 1, budgetReached: false });
    assert.equal((await rows(`${job}-p`))[0].status, "partial");
    const failed = await cron.startCronRun(`${job}-f`, "vercel-cron");
    await cron.finishCronRun(failed, null, new TypeError("Bearer sk-secret https://user:pw@host"));
    const [row] = await rows(`${job}-f`);
    assert.deepEqual([row.status, row.error], ["failed", "unexpected TypeError"]);
    assert.ok(!JSON.stringify(row).includes("sk-secret"));
  });
});

describe("the table's own rules", () => {
  it("refuses bad names, triggers, statuses, long errors and big counts, even from the owner", async () => {
    const bad = (sql: string) => db.$executeRawUnsafe(sql).then(() => "", (e: Error) => e.message);
    assert.match(await bad(`INSERT INTO "cron_run" ("job_name", "trigger") VALUES ('Bad Name', 'script')`), /cron_run_job_name_format/);
    assert.match(await bad(`INSERT INTO "cron_run" ("job_name", "trigger") VALUES ('${job}', 'somebody')`), /cron_run_trigger_values/);
    assert.match(await bad(`INSERT INTO "cron_run" ("job_name", "trigger", "status", "finished_at") VALUES ('${job}', 'script', 'weird', now())`), /cron_run_status_values/);
    assert.match(await bad(`INSERT INTO "cron_run" ("job_name", "trigger", "status", "finished_at", "error") VALUES ('${job}', 'script', 'failed', now(), '${"x".repeat(201)}')`), /cron_run_error_length/);
    assert.match(await bad(`INSERT INTO "cron_run" ("job_name", "trigger", "counts") VALUES ('${job}', 'script', '[1]')`), /cron_run_counts_shape/);
    assert.match(await bad(`INSERT INTO "cron_run" ("job_name", "trigger", "status") VALUES ('${job}', 'script', 'ok')`), /cron_run_finished_matches_status/);
  });

  it("cuts a long error and ignores non-object counts through the finish function", async () => {
    const id = await cron.startCronRun(`${job}-c`, "script");
    await db.$executeRaw`SELECT "prompy_cron_run_finish"(${id}::uuid, 'failed', '[1,2]'::jsonb, ${"y".repeat(500)})`;
    const [row] = await rows(`${job}-c`);
    assert.deepEqual([row.counts, (row.error as string).length], [{}, 200]);
  });
});

describe("retention and the admin views", () => {
  it("prunes runs older than the retention period (never below 30 days)", async () => {
    await db.$executeRaw`INSERT INTO "cron_run" ("job_name", "trigger", "started_at", "finished_at", "status") VALUES (${`${job}-old`}, 'script', now() - interval '200 days', now() - interval '200 days', 'ok'), (${`${job}-mid`}, 'script', now() - interval '100 days', now() - interval '100 days', 'ok')`;
    assert.ok((await cron.pruneCronRuns(180)) >= 1);
    assert.equal((await rows(`${job}-old`)).length, 0);
    assert.equal((await rows(`${job}-mid`)).length, 1);
    await cron.pruneCronRuns(1);
    assert.equal((await rows(`${job}-mid`)).length, 0, "a tiny value is raised to 30 days, so this goes only because it is 100 days old");
    const fresh = await cron.startCronRun(`${job}-fresh`, "script");
    await cron.pruneCronRuns(1);
    assert.equal((await rows(`${job}-fresh`)).length, 1, "a recent run is never pruned");
    await cron.finishCronRun(fresh, { claimed: 0, done: 0, retried: 0, failed: 0, budgetReached: false });
  });

  it("purges staff sign-in records older than the retention period and never keeps less than 30 days", async () => {
    const mark = `purge-${job}`;
    const left = async () => Number((await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM "admin_auth_event" WHERE "ip_address" = ${mark}`)[0].n);
    await db.$executeRaw`INSERT INTO "admin_auth_event" ("id", "occurred_at", "event_type", "ip_address") VALUES (uuidv7(), now() - interval '200 days', 'sign_in', ${mark}), (uuidv7(), now() - interval '100 days', 'sign_in', ${mark})`;
    assert.ok((await cron.pruneAdminAuthEvents(180)) >= 1);
    assert.equal(await left(), 1, "the 200-day-old record goes, the 100-day-old one stays");
    assert.equal(await cron.pruneAdminAuthEvents(1), 0, "a retention below 30 days is refused, so nothing is deleted");
    assert.equal(await left(), 1);
    assert.ok((await cron.pruneAdminAuthEvents(30)) >= 1, "the owner's cleanup of this test's own row");
    assert.equal(await left(), 0);
  });

  it("shows a run that never finished as 'did not finish' after 3 minutes, not before", async () => {
    await db.$executeRaw`INSERT INTO "cron_run" ("job_name", "trigger", "started_at") VALUES (${`${job}-stuck`}, 'vercel-cron', now() - interval '10 minutes'), (${`${job}-now`}, 'vercel-cron', now())`;
    const stuck = await db.$queryRaw<{ s: string }[]>`SELECT "display_status" AS "s" FROM "admin_cron_runs" WHERE "job_name" = ${`${job}-stuck`}`;
    const now = await db.$queryRaw<{ s: string }[]>`SELECT "display_status" AS "s" FROM "admin_cron_runs" WHERE "job_name" = ${`${job}-now`}`;
    assert.deepEqual([stuck[0].s, now[0].s], ["did_not_finish", "running"]);
  });

  it("the queue overview groups by kind and state and never shows a payload or error", async () => {
    const columns = await db.$queryRaw<{ c: string }[]>`SELECT column_name AS "c" FROM information_schema.columns WHERE table_name = 'admin_job_overview'`;
    assert.deepEqual(columns.map((c) => c.c).sort(), ["jobs", "kind", "max_attempts", "next_run_after", "oldest_created_at", "status"]);
    const cols = await db.$queryRaw<{ c: string }[]>`SELECT column_name AS "c" FROM information_schema.columns WHERE table_name = 'admin_cron_runs'`;
    assert.ok(!cols.some((c) => /secret|token|payload|password/i.test(c.c)));
  });
});

describe("the route records its runs", () => {
  it("records a scheduled run on GET and an admin run on POST, with counts", async () => {
    const before = Date.now() - 1000;
    const ok = await route.GET(get(SECRET));
    assert.equal(ok.status, 200);
    const body = await ok.json();
    assert.equal(typeof body.claimed, "number");
    const post = await route.POST(new Request("https://example.test/api/internal/search-index", { method: "POST", headers: { authorization: `Bearer ${process.env.SEARCH_ADMIN_SECRET}` } }));
    assert.equal(post.status, 200);
    const recorded = await db.$queryRaw<{ trigger: string; status: string; counts: Record<string, unknown> }[]>`
      SELECT "trigger", "status", "counts" FROM "cron_run" WHERE "job_name" = 'search-index' AND "started_at" >= ${new Date(before)} ORDER BY "started_at"`;
    assert.deepEqual(recorded.map((r) => r.trigger), ["vercel-cron", "admin"]);
    assert.ok(recorded.every((r) => ["ok", "partial"].includes(r.status)));
    assert.equal(typeof recorded[0].counts.claimed, "number");
    assert.equal(typeof recorded[0].counts.prunedRuns, "number", "the scheduled run prunes old runs");
    assert.equal(typeof recorded[1].counts.prunedRuns, "undefined", "a manual run does not prune");
    await db.$executeRaw`DELETE FROM "cron_run" WHERE "job_name" = 'search-index' AND "started_at" >= ${new Date(before)}`;
  });

  it("answers 404 and records nothing without the right secret", async () => {
    const before = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS "n" FROM "cron_run"`;
    assert.equal((await route.GET(get())).status, 404);
    assert.equal((await route.GET(get("wrong".padEnd(40, "x")))).status, 404);
    const after = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS "n" FROM "cron_run"`;
    assert.equal(after[0].n, before[0].n);
  });
});

describe("logging never breaks the job", () => {
  it("returns null or does nothing when the database refuses, and logs only a plain line", async () => {
    const lines: string[] = [];
    const original = console.warn;
    console.warn = (...args: unknown[]) => void lines.push(args.join(" "));
    try {
      assert.equal(await cron.startCronRun("Bad Name With Spaces", "script"), null, "the database refuses the name");
      await assert.doesNotReject(cron.finishCronRun("not-a-uuid", { claimed: 0, done: 0, retried: 0, failed: 0, budgetReached: false }));
      assert.equal(typeof (await cron.pruneCronRuns(Number.NaN)), "number");
    } finally {
      console.warn = original;
    }
    assert.ok(lines.length >= 2, "each failure is logged");
    assert.ok(lines.every((line) => line.startsWith("[cron-run]")));
    assert.ok(!lines.join("\n").match(/postgresql:|password|Bad Name|not-a-uuid/i), "no value or connection detail in the log line");
    assert.equal(await cron.finishCronRun(null, null), undefined, "a run that could not start is skipped");
  });
});
