/**
 * Every overview number against a direct SQL count on the base tables (not the views the
 * page reads), against a Neon TEST branch (never production). Fixtures are added so each
 * count has something to count. Run: DATABASE_URL=<test branch> npm run test:db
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
const overview = await import("@/lib/server/overview");

const pool = new pg.Pool({ connectionString: process.env.FIXTURE_DATABASE_URL ?? url, max: 3 });
const tag = `ov${Date.now().toString(36)}`;
const now = new Date();
const dayStart = (back: number) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - back));
const one = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows[0];
const num = async (sql: string, params: unknown[] = []) => Number((await one(sql, params)).n);
const promptIds: string[] = [];
const jobPromptIds: string[] = [];

async function user(label: string, o: { verified?: boolean; banned?: boolean; createdDaysAgo?: number; methods?: string[]; role?: string }) {
  const id = `${tag}-${label}`;
  await pool.query(`INSERT INTO "user" ("id", "name", "email", "email_verified", "banned", "role", "created_at", "updated_at") VALUES ($1, $1, $2, $3, $4, $6, now() - ($5 || ' days')::interval, now())`, [id, `${id}@overview-test.invalid`, o.verified ?? true, o.banned ?? false, String(o.createdDaysAgo ?? 0), o.role ?? "user"]);
  for (const method of o.methods ?? []) await pool.query(`INSERT INTO "account" ("id", "account_id", "provider_id", "user_id", "created_at", "updated_at") VALUES ($1, $2, $3, $4, now(), now())`, [`${id}-${method}`, `${id}-${method}`, method, id]);
  return id;
}
async function prompt(label: string, owner: string, o: { seed?: boolean; submit?: boolean; status?: string; staff?: boolean; publish?: boolean } = {}) {
  const id = (await one(`INSERT INTO "prompt" ("id", "slug", "owner_id", "is_seed", "updated_at") VALUES (uuidv7(), $1, $2, $3, now()) RETURNING "id"`, [`${tag}-${label}`, owner, o.seed ?? false])).id as string;
  promptIds.push(id);
  const rev = (await one(`INSERT INTO "prompt_revision" ("id", "prompt_id", "version", "title", "summary", "content_hash", "updated_at") VALUES (uuidv7(), $1, 1, $2, 's', $3, now()) RETURNING "id"`, [id, label, `${tag}-${label}`])).id as string;
  if (o.submit || o.publish || o.status === "archived") {
    await pool.query(`UPDATE "prompt" SET "status" = 'submitted', "visibility" = 'public' WHERE "id" = $1`, [id]);
    await pool.query(`UPDATE "prompt_revision" SET "state" = 'submitted', "submitted_at" = now() - interval '3 hours' WHERE "id" = $1`, [rev]);
  }
  if (o.publish) await pool.query(`SELECT "prompy_review_approve"($1, $2, NULL)`, [rev, `${tag}-adm`]);
  if (o.status === "archived") {
    // Only a published prompt can be archived; a staff takedown goes through the moderation function.
    await pool.query(`SELECT "prompy_review_approve"($1, $2, NULL)`, [rev, `${tag}-adm`]);
    if (o.staff) await pool.query(`SELECT "prompy_moderation_archive"($1, $2, 'Copied content')`, [id, `${tag}-adm`]);
    else await pool.query(`UPDATE "prompt" SET "status" = 'archived', "archived_at" = now() WHERE "id" = $1`, [id]);
  }
  return id;
}

before(async () => {
  await user("adm", { role: "admin", methods: ["credential"] });
  const real = await user("real", { methods: ["credential", "google"], createdDaysAgo: 0 });
  await user("old", { methods: ["github"], createdDaysAgo: 60, verified: false });
  await user("banned", { methods: ["credential"], banned: true, createdDaysAgo: 10 });
  const sample = await user("sample", { createdDaysAgo: 1 }); // no sign-in method, like the Prompy Samples account
  const reporter = await user("reporter", { methods: ["credential"] });
  await prompt("draft", real);
  await prompt("waiting", real, { submit: true });
  await prompt("takedown", real, { status: "archived", staff: true });
  await prompt("owner-archived", real, { status: "archived" });
  await prompt("sample-waiting", sample, { seed: true, submit: true });
  await prompt("sample-takedown", sample, { seed: true, status: "archived", staff: true });
  // A report must be about a listed prompt, by someone other than its owner, with real details (the database enforces all three).
  const reported = await prompt("reported", real, { publish: true });
  await pool.query(`INSERT INTO "report" ("id", "prompt_id", "reporter_id", "reason", "details", "updated_at") VALUES (uuidv7(), $1, $2, 'copied', 'Copied from another listing.', now())`, [reported, reporter]);
  const sampleReported = await prompt("sample-reported", sample, { seed: true, publish: true });
  await pool.query(`INSERT INTO "report" ("id", "prompt_id", "reporter_id", "reason", "details", "updated_at") VALUES (uuidv7(), $1, $2, 'copied', 'Copied from another listing.', now())`, [sampleReported, reporter]);
  for (const status of ["pending", "failed", "failed", "done"]) {
    const p = promptIds[0];
    jobPromptIds.push(p);
    await pool.query(`INSERT INTO "job_outbox" ("id", "kind", "payload", "status", "created_at") VALUES (uuidv7(), 'search.embed', $1, $2, now())`, [JSON.stringify({ promptId: p, tagged: tag }), status]);
  }
});

after(async () => {
  await pool.query(`DELETE FROM "job_outbox" WHERE "payload" ->> 'tagged' = $1`, [tag]).catch(() => {});
  await pool.query(`DELETE FROM "report" WHERE "prompt_id" = ANY($1)`, [promptIds]).catch(() => {});
  await pool.query(`DELETE FROM "prompt" WHERE "id" = ANY($1)`, [promptIds]).catch(() => {});
  await pool.query(`DELETE FROM "user" WHERE "id" LIKE $1`, [`${tag}%`]).catch(() => {});
  await pool.end();
  await db.$disconnect();
});

describe("user tiles equal direct counts", () => {
  const real = `EXISTS (SELECT 1 FROM "account" a WHERE a."user_id" = u."id")`;
  for (const samples of [false, true]) {
    it(`samples ${samples ? "on" : "off"}`, async () => {
      const scope = samples ? "TRUE" : real;
      const tiles = await overview.userTiles(now, samples);
      assert.equal(tiles.total, await num(`SELECT count(*)::int AS n FROM "user" u WHERE ${scope}`));
      assert.equal(tiles.new7, await num(`SELECT count(*)::int AS n FROM "user" u WHERE ${scope} AND u."created_at" >= $1`, [dayStart(6)]));
      assert.equal(tiles.new30, await num(`SELECT count(*)::int AS n FROM "user" u WHERE ${scope} AND u."created_at" >= $1`, [dayStart(29)]));
      assert.equal(tiles.verified, await num(`SELECT count(*)::int AS n FROM "user" u WHERE ${scope} AND u."email_verified"`));
      assert.equal(tiles.bannedNow, await num(`SELECT count(*)::int AS n FROM "user" u WHERE ${scope} AND coalesce(u."banned", false) AND (u."ban_expires" IS NULL OR u."ban_expires" > now())`));
      for (const method of ["credential", "google", "github"] as const) {
        assert.equal(tiles.methods[method], await num(`SELECT count(DISTINCT a."user_id")::int AS n FROM "account" a WHERE a."provider_id" = $1`, [method]));
      }
    });
  }
  it("leaves the sample account out only while samples are off", async () => {
    const off = await overview.userTiles(now, false);
    const on = await overview.userTiles(now, true);
    assert.equal(on.total - off.total, await num(`SELECT count(*)::int AS n FROM "user" u WHERE NOT ${real}`));
    assert.ok(on.total > off.total);
  });
});

describe("content tiles equal direct counts", () => {
  for (const samples of [false, true]) {
    it(`samples ${samples ? "on" : "off"}`, async () => {
      const scope = samples ? "TRUE" : `NOT p."is_seed"`;
      const tiles = await overview.contentTiles(now, samples);
      const rows = (await pool.query(`SELECT CASE WHEN p."status" = 'archived' AND p."archived_by_staff" THEN 'taken_down' ELSE p."status"::text END AS s, count(*)::int AS n FROM "prompt" p WHERE ${scope} GROUP BY 1`)).rows;
      assert.deepEqual(tiles.byStatus, Object.fromEntries(rows.map((r) => [r.s, r.n])));
      assert.equal(tiles.reviewWaiting, await num(`SELECT count(*)::int AS n FROM "prompt_revision" r JOIN "prompt" p ON p."id" = r."prompt_id" WHERE r."state" = 'submitted' AND ${scope}`));
      const oldest = (await one(`SELECT min(r."submitted_at") AS m FROM "prompt_revision" r JOIN "prompt" p ON p."id" = r."prompt_id" WHERE r."state" = 'submitted' AND ${scope}`)).m as Date | null;
      assert.equal(tiles.reviewOldest?.getTime() ?? null, oldest?.getTime() ?? null);
      assert.equal(tiles.takedowns30, await num(`SELECT count(*)::int AS n FROM "prompt" p WHERE ${scope} AND p."status" = 'archived' AND p."archived_by_staff" AND p."archived_at" >= $1`, [dayStart(29)]));
    });
  }
  it("keeps the fixtures' samples out by default", async () => {
    const off = await overview.contentTiles(now, false);
    const on = await overview.contentTiles(now, true);
    assert.equal(on.reviewWaiting - off.reviewWaiting, 1);
    assert.equal(on.takedowns30 - off.takedowns30, 1);
  });
});

describe("report tiles equal direct counts", () => {
  for (const samples of [false, true]) {
    it(`samples ${samples ? "on" : "off"}`, async () => {
      const scope = samples ? "TRUE" : `r."prompt_id" NOT IN (SELECT p."id" FROM "prompt" p WHERE p."is_seed")`;
      const tiles = await overview.reportTiles(samples);
      assert.equal(tiles.open, await num(`SELECT count(*)::int AS n FROM "report" r WHERE r."status" = 'open' AND ${scope}`));
      assert.equal(tiles.everFiled, await num(`SELECT count(*)::int AS n FROM "report" r WHERE ${scope}`));
      const oldest = (await one(`SELECT min(r."created_at") AS m FROM "report" r WHERE r."status" = 'open' AND ${scope}`)).m as Date | null;
      assert.equal(tiles.oldestOpen?.getTime() ?? null, oldest?.getTime() ?? null);
    });
  }
});

describe("search tiles equal direct counts", () => {
  it("counts waiting and failed embedding jobs", async () => {
    const tiles = await overview.searchTiles();
    assert.equal(tiles.backlog, await num(`SELECT count(*)::int AS n FROM "job_outbox" WHERE "kind" = 'search.embed' AND "status" IN ('pending', 'running')`));
    assert.equal(tiles.failed, await num(`SELECT count(*)::int AS n FROM "job_outbox" WHERE "kind" = 'search.embed' AND "status" = 'failed'`));
    assert.ok(tiles.failed >= 2 && tiles.backlog >= 1);
  });
});
