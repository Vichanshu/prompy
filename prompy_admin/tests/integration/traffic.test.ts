/**
 * The visit and prompt numbers of issues #105 and #106 against direct SQL on a Neon TEST branch
 * (never production). Totals sit in April 2001; today's events are added and removed here.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import pg from "pg";

process.env.ADMIN_AUTH_SECRET = "test-secret-".padEnd(48, "x");
process.env.ADMIN_URL = "http://localhost:3100";
process.env.ADMIN_DB_ENVIRONMENT = "test";

const url = process.env.DATABASE_URL;
if (!url || /ep-curly-mode/.test(url) || /ep-curly-mode/.test(process.env.FIXTURE_DATABASE_URL ?? "")) throw new Error("Set DATABASE_URL to a Neon TEST branch.");

const { db } = await import("@/lib/db");
const { parseRange } = await import("@/lib/analytics/range");
const { breakdown, series, sum } = await import("@/lib/analytics/totals");
const traffic = await import("@/lib/server/traffic");
const exporter = await import("@/lib/server/analytics-export");

const pool = new pg.Pool({ connectionString: process.env.FIXTURE_DATABASE_URL ?? url, max: 2 });
const tag = `tr${Date.now().toString(36)}`;
const range = parseRange({ from: "2001-04-10", to: "2001-04-12" }, new Date());
const events: string[] = [];
const prompts: Record<string, string> = {};
let safe = false;

const total = (day: string, metric: string, value: number, dimension = "", label = "") =>
  pool.query(`INSERT INTO "analytics_daily" ("day", "metric", "dimension", "label", "total") VALUES ($1, $2, $3, $4, $5)`, [day, metric, dimension, label, value]);

async function event(name: string, visitor: string, own = false) {
  const id = randomUUID();
  events.push(id);
  await pool.query(
    `INSERT INTO "analytics_event" ("id", "name", "version", "at", "day", "visitor_key", "is_own", "props") VALUES ($1, $2, 1, now(), (now() AT TIME ZONE 'UTC')::date, $3, $4, '{}')`,
    [id, name, visitor.repeat(32), own],
  );
}

async function approve(revision: string) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`SELECT "prompy_review_approve"($1, $2, NULL)`, [revision, `${tag}-staff`]);
    await client.query("COMMIT");
  } finally {
    client.release();
  }
}

before(async () => {
  const { rows } = await pool.query(`SELECT count(*)::int AS n FROM "analytics_daily" WHERE "day" < '2002-01-01'`);
  assert.equal(rows[0].n, 0, "2001 must be empty");
  safe = true;
  for (const [label, role] of [["owner", "user"], ["staff", "reviewer"]]) {
    await pool.query(`INSERT INTO "user" ("id", "name", "email", "email_verified", "role", "created_at", "updated_at") VALUES ($1, $1, $2, true, $3, now(), now())`, [`${tag}-${label}`, `${tag}-${label}@traffic-test.invalid`, role]);
  }
  for (const label of ["public", "private"]) {
    const prompt = (await pool.query(`INSERT INTO "prompt" ("id", "slug", "owner_id", "updated_at") VALUES (uuidv7(), $1, $2, now()) RETURNING "id"`, [`${tag}-${label}`, `${tag}-owner`])).rows[0].id as string;
    prompts[label] = prompt;
    const revision = (await pool.query(`INSERT INTO "prompt_revision" ("id", "prompt_id", "version", "title", "summary", "content_hash", "updated_at") VALUES (uuidv7(), $1, 1, $2, 's', $3, now()) RETURNING "id"`, [prompt, `${tag} ${label}`, `${tag}-${label}`])).rows[0].id as string;
    await pool.query(`UPDATE "prompt" SET "status" = 'submitted', "visibility" = 'public' WHERE "id" = $1`, [prompt]);
    await pool.query(`UPDATE "prompt_revision" SET "state" = 'submitted', "submitted_at" = now() WHERE "id" = $1`, [revision]);
    // Only the first is approved: a prompt that is not published must never be named.
    if (label === "public") await approve(revision);
  }
  for (const [day, views] of [["2001-04-07", 8], ["2001-04-10", 5], ["2001-04-11", 0]] as const) await total(day, "page_views", views);
  await total("2001-04-10", "page_views", 3, "route", "/explore");
  await total("2001-04-10", "prompt_views", 4, "prompt", prompts.public);
  await total("2001-04-10", "prompt_views", 9, "prompt", prompts.private);
});

after(async () => {
  if (safe) {
    await pool.query(`DELETE FROM "analytics_daily" WHERE "day" < '2002-01-01'`);
    await pool.query(`DELETE FROM "analytics_event" WHERE "id" = ANY($1::uuid[])`, [events]);
    // Approved revisions and decisions are append-only, so the prompt is left private on the test branch.
    await pool.query(`UPDATE "prompt" SET "status" = 'archived', "visibility" = 'private' WHERE "owner_id" = $1 AND "status" = 'published'`, [`${tag}-owner`]);
    await pool.query(`DELETE FROM "prompt" WHERE "owner_id" = $1 AND "status" = 'submitted'`, [`${tag}-owner`]);
  }
});

describe("totals read by the analytics pages", () => {
  it("match a direct sum of the table, for the range and the period before", async () => {
    const rows = await traffic.loadTotals(range, ["prompt_views"]);
    const direct = async (from: string, to: string) =>
      Number((await pool.query(`SELECT sum("total") AS n FROM "analytics_daily" WHERE "metric" = 'page_views' AND "dimension" = '' AND "day" BETWEEN $1 AND $2`, [from, to])).rows[0].n);
    assert.equal(sum(series(rows, range, "page_views")), await direct(range.from, range.to));
    assert.equal(sum(series(rows, range.previous, "page_views")), await direct(range.previous.from, range.previous.to));
    assert.deepEqual(series(rows, range, "page_views").map((p) => p.value), [5, 0, null]);
    assert.deepEqual(breakdown(rows, range, "page_views", "route"), [{ label: "/explore", total: 3 }]);
  });

  it("names only prompts that are public now", async () => {
    const names = await traffic.publicPrompts([prompts.public, prompts.private]);
    assert.deepEqual([...names.keys()], [prompts.public]);
    await pool.query(`UPDATE "prompt" SET "status" = 'archived', "visibility" = 'private' WHERE "id" = $1`, [prompts.public]);
    assert.equal((await traffic.publicPrompts([prompts.public])).size, 0, "taken down and made private");
  });

  it("counts today so far from today's events, without a creator's own copies", async () => {
    const before = await traffic.loadToday();
    await event("page_view", "a");
    await event("page_view", "a");
    await event("search_performed", "a");
    await event("prompt_copied", "a");
    await event("prompt_copied", "b", true);
    const now = await traffic.loadToday();
    assert.deepEqual(
      [now.page_views - before.page_views, now.visitors - before.visitors, now.searches - before.searches, now.prompt_copies - before.prompt_copies],
      [2, 1, 1, 1],
    );
    const direct = (await pool.query(`SELECT count(*)::int AS n FROM "analytics_event" WHERE "name" = 'page_view' AND "day" = (now() AT TIME ZONE 'UTC')::date`)).rows[0].n;
    assert.equal(now.page_views, direct);
  });
});

describe("CSV export", () => {
  const entries = async (actor: string) =>
    (await pool.query(`SELECT "data" FROM "audit_log" WHERE "action" = 'analytics.export' AND "actor_id" = $1`, [actor])).rows;

  it("gives an admin the totals with empty cells, and writes one audit entry", async () => {
    await pool.query(`INSERT INTO "user" ("id", "name", "email", "email_verified", "role", "created_at", "updated_at") VALUES ($1, $1, $2, true, 'admin', now(), now())`, [`${tag}-admin`, `${tag}-admin@traffic-test.invalid`]);
    const result = await exporter.exportTotals(`${tag}-admin`, "overview", range);
    assert.ok(result);
    const lines = result.csv.trim().split("\r\n");
    assert.ok(lines.includes("2001-04-10,page_views,,,5"));
    assert.ok(lines.includes("2001-04-11,searches,,,0"));
    assert.ok(lines.includes("2001-04-12,page_views,,,"));
    const written = await entries(`${tag}-admin`);
    assert.equal(written.length, 1);
    assert.equal((written[0].data as { from: string }).from, "2001-04-10");
  });

  it("is refused to reviewers and members by the database, with no entry", async () => {
    for (const who of [`${tag}-staff`, `${tag}-owner`]) {
      await assert.rejects(exporter.exportTotals(who, "overview", range), /prompy_admin_not_admin/, who);
      assert.equal((await entries(who)).length, 0);
    }
  });
});

after(async () => {
  await pool.end();
  await db.$disconnect();
});
