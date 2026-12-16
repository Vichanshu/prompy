/**
 * Search operations through the same server code the actions call, against a Neon TEST
 * branch (never production), plus the run-now client against a local fake of the app's
 * route. Run: DATABASE_URL=<test branch> npm run test:db
 */
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { after, before, describe, it } from "node:test";
import pg from "pg";

process.env.ADMIN_AUTH_SECRET = "test-secret-".padEnd(48, "x");
process.env.ADMIN_URL = "http://localhost:3100";
process.env.ADMIN_DB_ENVIRONMENT = "test";

const url = process.env.DATABASE_URL;
if (!url || /ep-curly-mode/.test(url) || /ep-curly-mode/.test(process.env.FIXTURE_DATABASE_URL ?? "")) throw new Error("Set DATABASE_URL to a Neon TEST branch.");

const { db } = await import("@/lib/db");
const search = await import("@/lib/server/search");
const { runQueueNow } = await import("@/lib/server/search-run");
const { parseSearchFilters } = await import("@/lib/search/filters");
const { DAILY_TOKEN_CAP } = await import("@/lib/search/budget");

const pool = new pg.Pool({ connectionString: process.env.FIXTURE_DATABASE_URL ?? url, max: 3 });
const tag = `so${Date.now().toString(36)}`;
const U = { owner: `${tag}-own`, admin: `${tag}-adm`, reviewer: `${tag}-rev`, plain: `${tag}-plain`, banned: `${tag}-ban` };
const roleOf: Record<string, string> = { [U.admin]: "admin", [U.reviewer]: "reviewer", [U.banned]: "admin" };
const filters = (extra: Record<string, string> = {}) => parseSearchFilters({ q: tag, ...extra });
const refusal = (promise: Promise<unknown>) => promise.then(() => "", (error: unknown) => String((error as Error).message));
const audit = async (action: string) => (await pool.query(`SELECT "actor_id", "data" FROM "audit_log" WHERE "action" = $1 AND "actor_id" LIKE $2 ORDER BY "id"`, [action, `${tag}%`])).rows;
let promptA = "";
let promptB = "";
let savedBudget: { window_start: Date; count: number } | undefined;

/** A published prompt: made, submitted and approved through the review function (which queues its embedding job). */
async function publish(label: string) {
  const id = (await pool.query(`INSERT INTO "prompt" ("id", "slug", "owner_id", "updated_at") VALUES (uuidv7(), $1, $2, now()) RETURNING "id"`, [`${tag}-${label}`, U.owner])).rows[0].id as string;
  const rev = (await pool.query(`INSERT INTO "prompt_revision" ("id", "prompt_id", "version", "title", "summary", "content_hash", "updated_at") VALUES (uuidv7(), $1, 1, $2, 'A summary', $3, now()) RETURNING "id"`, [id, `${tag} ${label}`, `${tag}-h-${label}`])).rows[0].id as string;
  await pool.query(`INSERT INTO "prompt_revision_body" ("revision_id", "body") VALUES ($1, 'body')`, [rev]);
  await pool.query(`UPDATE "prompt_revision" SET "state" = 'submitted', "submitted_at" = now() WHERE "id" = $1`, [rev]);
  await pool.query(`UPDATE "prompt" SET "status" = 'submitted', "visibility" = 'public' WHERE "id" = $1`, [id]);
  await pool.query(`SELECT "prompy_review_approve"($1, $2, NULL)`, [rev, U.admin]);
  return id;
}

before(async () => {
  for (const id of Object.values(U)) {
    await pool.query(`INSERT INTO "user" ("id", "name", "email", "email_verified", "role", "banned", "created_at", "updated_at") VALUES ($1, $1, $2, true, $3, $4, now(), now())`, [id, `${id}@search-test.invalid`, roleOf[id] ?? "user", id === U.banned]);
    await pool.query(`INSERT INTO "profile" ("user_id", "handle", "display_name", "updated_at") VALUES ($1, $2, $1, now())`, [id, `h${tag}${id.slice(-4)}`.replace(/[^a-z0-9]/gi, "").toLowerCase().slice(0, 20)]);
  }
  promptA = await publish("alpha");
  promptB = await publish("beta");
  savedBudget = (await pool.query(`SELECT "window_start", "count" FROM "api_rate_limit" WHERE "key" = 'search:embed-tokens'`)).rows[0];
});

after(async () => {
  if (savedBudget) await pool.query(`UPDATE "api_rate_limit" SET "window_start" = $1, "count" = $2 WHERE "key" = 'search:embed-tokens'`, [savedBudget.window_start, savedBudget.count]).catch(() => {});
  else await pool.query(`DELETE FROM "api_rate_limit" WHERE "key" = 'search:embed-tokens'`).catch(() => {});
  await pool.query(`DELETE FROM "search_embed_event" WHERE "prompt_id" = ANY($1)`, [[promptA, promptB]]).catch(() => {});
  await pool.query(`DELETE FROM "job_outbox" WHERE "kind" = 'search.embed' AND "payload" ->> 'promptId' = ANY($1)`, [[promptA, promptB]]).catch(() => {});
  await pool.query(`DELETE FROM "prompt" WHERE "owner_id" LIKE $1`, [`${tag}%`]).catch(() => {});
  await pool.query(`DELETE FROM "user" WHERE "id" LIKE $1`, [`${tag}%`]).catch(() => {});
  await pool.end();
  await db.$disconnect();
});

describe("status, jobs and log", () => {
  it("lists each prompt once per model with its job, and filters", async () => {
    const all = await search.listStatus(filters());
    const mine = all.rows.filter((r) => r.promptId === promptA);
    assert.deepEqual(mine.map((r) => r.model).sort(), ["bge-m3", "qwen3-embedding-0.6b"]);
    assert.ok(mine.every((r) => r.isCurrent === false && r.embeddedAt === null), "nothing embedded yet");
    assert.ok(mine.every((r) => r.jobStatus === "pending"), "the approval queued a job");
    assert.equal((await search.listStatus(filters({ model: "bge-m3" }))).rows.filter((r) => r.promptId === promptA).length, 1);
    assert.equal((await search.listStatus(filters({ fresh: "current" }))).rows.length, 0);
    assert.equal((await search.listStatus(filters({ q: `${tag}-alpha` }))).rows.length, 2);
    assert.deepEqual((await search.listStatus(filters(), promptB)).rows.map((r) => r.promptId), [promptB, promptB]);
  });

  it("lists the queue and the log, and shows no vector or text columns", async () => {
    await pool.query(`INSERT INTO "search_embed_event" ("prompt_id", "model", "outcome", "error", "tokens", "duration_ms", "run_source") VALUES ($1, 'bge-m3', 'failed', 'embedding http 429', 120, 340, 'admin')`, [promptA]);
    const jobs = await search.listJobs(filters());
    assert.ok(jobs.rows.some((j) => j.promptId === promptA && j.status === "pending"));
    const log = await search.listLog(filters({ outcome: "failed" }));
    assert.equal(log.rows.length, 1);
    assert.deepEqual([log.rows[0].model, log.rows[0].error, log.rows[0].tokens, log.rows[0].runSource], ["bge-m3", "embedding http 429", 120, "admin"]);
    const byTitle = await search.listLog(parseSearchFilters({ q: `${tag} alpha` }));
    assert.deepEqual(byTitle.rows.map((r) => r.promptId), [promptA], "the log is found by title as well as by address");
    assert.equal((await search.listLog(parseSearchFilters({ q: `${tag} beta` }))).rows.length, 0, "another prompt's title does not match");
    assert.equal((await search.listLog(filters({ outcome: "embedded" }))).rows.length, 0);
    assert.equal((await search.listLog(filters({ from: "2999-01-01" }))).rows.length, 0);
    assert.equal((await search.listLog(filters(), promptA, 1)).rows.length, 1);
    assert.equal((await search.listLog(filters(), promptB)).rows.length, 0);
    const text = JSON.stringify([await search.listStatus(filters()), jobs, log]);
    assert.ok(!/embedding"|vector|embed_text|content_hash|body/i.test(text.replace(/embedding http/g, "")), "no vectors or text");
    assert.ok(!text.includes("search-test.invalid"), "no email");
    assert.equal(typeof (await search.jobCounts()).pending, "number");
  });
});

describe("the budget", () => {
  it("reads today's use from the counter, and 0 when the counter is from an earlier day", async () => {
    await pool.query(`DELETE FROM "api_rate_limit" WHERE "key" = 'search:embed-tokens'`);
    assert.equal(await search.getBudgetUsed(), 0, "no counter yet");
    await pool.query(`INSERT INTO "api_rate_limit" ("key", "window_start", "count") VALUES ('search:embed-tokens', date_bin(make_interval(secs => 86400), now(), TIMESTAMPTZ 'epoch'), 3500000)`);
    assert.equal(await search.getBudgetUsed(), 3_500_000);
    await pool.query(`UPDATE "api_rate_limit" SET "window_start" = "window_start" - interval '1 day' WHERE "key" = 'search:embed-tokens'`);
    assert.equal(await search.getBudgetUsed(), 0, "yesterday's counter does not count");
    assert.ok(DAILY_TOKEN_CAP > 0);
  });
});

describe("queueing work", () => {
  it("re-indexes chosen prompts and everything, and audits each with the actor", async () => {
    assert.ok((await search.reindex(U.admin, [promptA], false)) >= 1);
    assert.ok((await search.reindex(U.admin, [promptA, promptB], true)) >= 2);
    assert.ok((await search.reindex(U.admin, null, false)) >= 2);
    const entries = await audit("search.reindex");
    assert.equal(entries.length, 3);
    assert.ok(entries.every((e) => e.actor_id === U.admin));
    assert.deepEqual(entries.map((e) => [e.data.scope, e.data.force]), [["prompts", false], ["prompts", true], ["all", false]]);
  });

  it("gives failed jobs a fresh start and audits it", async () => {
    await pool.query(`UPDATE "job_outbox" SET "status" = 'failed', "attempts" = 8, "last_error" = 'embedding http 500' WHERE "kind" = 'search.embed' AND "payload" ->> 'promptId' = $1`, [promptA]);
    assert.ok((await search.jobCounts()).failed >= 1);
    assert.ok((await search.retryFailed(U.admin)) >= 1);
    const job = (await pool.query(`SELECT "status", "attempts" FROM "job_outbox" WHERE "kind" = 'search.embed' AND "payload" ->> 'promptId' = $1 ORDER BY "created_at" DESC LIMIT 1`, [promptA])).rows[0];
    assert.deepEqual([job.status, job.attempts], ["pending", 0]);
    assert.equal((await audit("search.retry_failed")).length, 1);
  });

  it("records a run with counts only, bounded", async () => {
    await search.logRun(U.admin, { claimed: 5, done: 4, retried: 1, failed: 0, budgetReached: false });
    await search.logRun(U.admin, { claimed: 9_999_999, done: -4, retried: 0, failed: 0, budgetReached: true });
    const [first, second] = await audit("search.run_now");
    assert.deepEqual(first.data, { claimed: 5, done: 4, retried: 1, failed: 0, budgetReached: false });
    assert.deepEqual([second.data.claimed, second.data.done, second.data.budgetReached], [100_000, 0, true]);
  });

  it("refuses a reviewer, a member, a banned admin and an unknown actor on every function", async () => {
    for (const actor of [U.reviewer, U.plain, U.banned, `${tag}-nobody`]) {
      for (const result of [
        await refusal(search.reindex(actor, [promptA], false)),
        await refusal(search.reindex(actor, null, true)),
        await refusal(search.retryFailed(actor)),
        await refusal(search.logRun(actor, { claimed: 1, done: 1, retried: 0, failed: 0, budgetReached: false })),
      ]) assert.match(result, /prompy_admin_not_admin/, `${actor} was allowed`);
    }
    assert.equal((await audit("search.reindex")).length, 3, "refused calls leave no audit entry");
  });
});

describe("run now, against a fake of the app's route", () => {
  const SECRET = "r".repeat(40);
  let server: Server;
  let base = "";
  let seen: { method?: string; auth?: string; path?: string }[] = [];
  let reply: { status: number; body: unknown; delayMs?: number } = { status: 200, body: {} };
  const settings = (url: string, secret = SECRET) => { process.env.PROMPY_APP_URL = url; process.env.SEARCH_ADMIN_SECRET = secret; };

  before(async () => {
    server = createServer((req: IncomingMessage, res) => {
      seen.push({ method: req.method, auth: req.headers.authorization, path: req.url });
      setTimeout(() => { res.writeHead(reply.status, { "content-type": "application/json" }); res.end(JSON.stringify(reply.body)); }, reply.delayMs ?? 0);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  });
  after(async () => {
    delete process.env.PROMPY_APP_URL;
    delete process.env.SEARCH_ADMIN_SECRET;
    await new Promise((resolve) => server.close(resolve));
  });

  it("posts with the secret in the header only, and returns the counts", async () => {
    seen = [];
    settings(base);
    reply = { status: 200, body: { claimed: 3, done: 2, retried: 1, failed: 0, budgetReached: false, backlog: { pending: 4 } } };
    const outcome = await runQueueNow();
    assert.deepEqual(outcome, { ok: true, result: { claimed: 3, done: 2, retried: 1, failed: 0, budgetReached: false, pending: 4 } });
    assert.deepEqual(seen, [{ method: "POST", auth: `Bearer ${SECRET}`, path: "/api/internal/search-index" }]);
    assert.ok(!JSON.stringify(outcome).includes(SECRET), "the secret is never in the result");
  });

  it("reports a wrong secret (404), a bad answer and an unreachable app as a plain failure", async () => {
    settings(base);
    reply = { status: 404, body: "Not found" };
    assert.deepEqual(await runQueueNow(), { ok: false, reason: "failed" });
    reply = { status: 200, body: { claimed: "many" } };
    assert.deepEqual(await runQueueNow(), { ok: false, reason: "failed" });
    settings("http://127.0.0.1:1");
    const outcome = await runQueueNow();
    assert.deepEqual(outcome, { ok: false, reason: "failed" });
    assert.ok(!JSON.stringify(outcome).includes(SECRET));
  });

  it("does not follow a redirect and does nothing when the settings are missing", async () => {
    settings(base);
    reply = { status: 302, body: {} };
    assert.deepEqual(await runQueueNow(), { ok: false, reason: "failed" });
    delete process.env.SEARCH_ADMIN_SECRET;
    seen = [];
    assert.deepEqual(await runQueueNow(), { ok: false, reason: "not_set" });
    assert.equal(seen.length, 0, "no request was made");
  });
});
