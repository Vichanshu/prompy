/**
 * Every Analytics number against a direct SQL count on the base tables (not the views the page
 * reads), on a Neon TEST branch (never production). The fixtures sit in March 2001, where no other
 * data is, so exact totals can be checked too. Run: DATABASE_URL=<test branch> npm run test:db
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
const { parseRange } = await import("@/lib/analytics/range");
const analytics = await import("@/lib/server/analytics");

const pool = new pg.Pool({ connectionString: process.env.FIXTURE_DATABASE_URL ?? url, max: 3 });
const tag = `an${Date.now().toString(36)}`;
const one = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows[0];
const num = async (sql: string, params: unknown[] = []) => Number((await one(sql, params)).n);
const promptIds: string[] = [];

const range = parseRange({ from: "2001-03-10", to: "2001-03-12" }, new Date());
const recent = parseRange({ days: "90" }, new Date());
const STAFF = `string_to_array(replace(coalesce(u."role", ''), ' ', ''), ',') && ARRAY['reviewer', 'admin', 'superadmin']`;
const MEMBER = `NOT (${STAFF}) AND EXISTS (SELECT 1 FROM "account" a WHERE a."user_id" = u."id")`;

async function user(label: string, at: string, o: { role?: string; verified?: boolean; methods?: string[] } = {}) {
  const id = `${tag}-${label}`;
  await pool.query(
    `INSERT INTO "user" ("id", "name", "email", "email_verified", "role", "created_at", "updated_at") VALUES ($1, $1, $2, $3, $4, $5, now())`,
    [id, `${id}@analytics-test.invalid`, o.verified ?? true, o.role ?? "user", at],
  );
  for (const method of o.methods ?? ["credential"]) {
    await pool.query(`INSERT INTO "account" ("id", "account_id", "provider_id", "user_id", "created_at", "updated_at") VALUES ($1, $1, $2, $3, now(), now())`, [`${id}-${method}`, method, id]);
  }
  return id;
}

/**
 * A staff decision made through the app's own function, plus a copy of it dated `at`: decisions are
 * append-only, so the date of the real one cannot be moved out of today.
 */
async function decide(rev: string, decision: "approve" | "request_changes", at: string) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    if (decision === "approve") await client.query(`SELECT "prompy_review_approve"($1, $2, NULL)`, [rev, `${tag}-staff`]);
    else await client.query(`SELECT "prompy_review_request_changes"($1, $2, 'Fix this', NULL)`, [rev, `${tag}-staff`]);
    await client.query(`SELECT set_config('prompy.actor', 'staff', true)`);
    await client.query(`INSERT INTO "review_decision" ("id", "revision_id", "reviewer_id", "decision", "note_to_author", "created_at") VALUES (uuidv7(), $1, $2, $3::review_decision_kind, 'Fix this', $4)`, [rev, `${tag}-staff`, decision, at]);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/** A published prompt, approved at `at` and submitted `hours` before. `sentBack` is an earlier "changes requested". */
async function published(label: string, owner: string, at: string, hours: number, o: { seed?: boolean; sentBack?: string } = {}) {
  const id = (await one(`INSERT INTO "prompt" ("id", "slug", "owner_id", "is_seed", "updated_at") VALUES (uuidv7(), $1, $2, $3, now()) RETURNING "id"`, [`${tag}-${label}`, owner, o.seed ?? false])).id as string;
  promptIds.push(id);
  const rev = (
    await one(`INSERT INTO "prompt_revision" ("id", "prompt_id", "version", "title", "summary", "content_hash", "updated_at") VALUES (uuidv7(), $1, 1, $2, 's', $3, now()) RETURNING "id"`, [id, label, `${tag}-${label}`])
  ).id as string;
  const submit = async () => {
    await pool.query(`UPDATE "prompt" SET "status" = 'submitted', "visibility" = 'public' WHERE "id" = $1`, [id]);
    await pool.query(`UPDATE "prompt_revision" SET "state" = 'submitted', "submitted_at" = $2::timestamptz - make_interval(hours => $3) WHERE "id" = $1`, [rev, at, hours]);
  };
  await submit();
  if (o.sentBack) {
    await decide(rev, "request_changes", o.sentBack);
    await submit();
  }
  await decide(rev, "approve", at);
  await pool.query(`UPDATE "prompt" SET "published_at" = $2 WHERE "id" = $1`, [id, at]);
  return id;
}
const star = (who: string, prompt: string, at: string) => pool.query(`INSERT INTO "star" ("user_id", "prompt_id", "created_at") VALUES ($1, $2, $3)`, [who, prompt, at]);

before(async () => {
  const staff = await user("staff", "2001-03-10T12:00:00Z", { role: "admin" });
  const early = await user("early", "2001-03-08T12:00:00Z");
  const first = await user("first", "2001-03-10T00:00:00Z", { methods: ["credential", "google"] }); // the first moment of the range
  const last = await user("last", "2001-03-12T23:59:59.999Z", { verified: false, methods: ["github"] }); // the last one
  await user("after", "2001-03-13T00:00:00Z"); // one moment too late
  const sample = await user("sample", "2001-03-11T12:00:00Z", { methods: [] });

  const old = await published("old", early, "2001-03-08T12:00:00Z", 1);
  await published("second", early, "2001-03-11T12:00:00Z", 2); // early is not a new creator in the range
  const fresh = await published("fresh", first, "2001-03-11T12:00:00Z", 4, { sentBack: "2001-03-10T01:00:00Z" }); // sent back, then submitted again: that first submission time is gone
  await published("late", last, "2001-03-12T12:00:00Z", 60);
  const seed = await published("seed", sample, "2001-03-11T12:00:00Z", 5, { seed: true });
  await published("by-staff", staff, "2001-03-11T12:00:00Z", 6);

  await star(early, fresh, "2001-03-12T01:00:00Z");
  await star(last, fresh, "2001-03-12T02:00:00Z");
  await star(first, old, "2001-03-10T02:00:00Z");
  await star(staff, old, "2001-03-10T02:00:00Z"); // staff: left out
  await star(early, seed, "2001-03-10T02:00:00Z"); // sample: left out
  await star(last, old, "2001-03-09T23:59:59Z"); // the period before
});

after(async () => {
  await pool.query(`DELETE FROM "prompt" WHERE "id" = ANY($1)`, [promptIds]).catch(() => {});
  await pool.query(`DELETE FROM "user" WHERE "id" LIKE $1`, [`${tag}%`]).catch(() => {});
  await pool.end();
  await db.$disconnect();
});

describe("exact totals for the fixture days", () => {
  it("sign-ups", async () => {
    const s = await analytics.signupStats(range, range.previous);
    assert.deepEqual(s.days, [{ day: "2001-03-10", signups: 1, verified: 1 }, { day: "2001-03-12", signups: 1, verified: 0 }]);
    assert.equal(s.previous, 1);
    assert.deepEqual(s.methods, { credential: 1, google: 1, github: 1 });
  });
  it("publishing", async () => {
    assert.deepEqual(await analytics.publishingStats(range, range.previous), {
      days: [{ day: "2001-03-11", published: 2 }, { day: "2001-03-12", published: 1 }],
      previous: 1, free: 3, paid: 0, newCreators: 2, previousCreators: 1,
    });
  });
  it("reviews, without timing a decision whose submission time was overwritten", async () => {
    assert.deepEqual(await analytics.reviewStats(range, range.previous), {
      approve: 3, request_changes: 1, reject: 0, previous: 1, timed: 3, medianSeconds: 4 * 3600, slowestSeconds: 60 * 3600,
    });
  });
  it("stars", async () => {
    const s = await analytics.starStats(range, range.previous);
    assert.deepEqual(s.days, [{ day: "2001-03-10", stars: 1 }, { day: "2001-03-12", stars: 2 }]);
    assert.equal(s.previous, 1);
    assert.deepEqual(s.prompts.map((p) => [p.title, p.stars]), [["fresh", 2], ["old", 1]]);
  });
  it("gives no rows and no time for days with nothing", async () => {
    const empty = parseRange({ from: "2001-01-01", to: "2001-01-02" }, new Date());
    assert.deepEqual((await analytics.signupStats(empty, empty.previous)).days, []);
    const r = await analytics.reviewStats(empty, empty.previous);
    assert.deepEqual([r.approve, r.timed, r.medianSeconds, r.slowestSeconds], [0, 0, null, null]);
    assert.deepEqual((await analytics.starStats(empty, empty.previous)).prompts, []);
  });
});

describe("the last 90 days equal direct counts on the tables", () => {
  const span = [recent.start, recent.end];
  const sum = <K extends string>(rows: Record<K, number>[], key: K) => rows.reduce((total, row) => total + row[key], 0);
  it("sign-ups", async () => {
    const s = await analytics.signupStats(recent, recent.previous);
    const direct = `SELECT count(*) AS n FROM "user" u WHERE ${MEMBER} AND u."created_at" >= $1 AND u."created_at" < $2`;
    assert.equal(sum(s.days, "signups"), await num(direct, span));
    assert.equal(sum(s.days, "verified"), await num(`${direct} AND u."email_verified"`, span));
  });
  it("publishing", async () => {
    const p = await analytics.publishingStats(recent, recent.previous);
    const direct = `SELECT count(*) AS n FROM "prompt" p JOIN "user" u ON u."id" = p."owner_id" WHERE NOT p."is_seed" AND ${MEMBER} AND p."published_at" >= $1 AND p."published_at" < $2`;
    assert.equal(sum(p.days, "published"), await num(direct, span));
    assert.equal(p.paid, await num(`${direct} AND p."access" = 'paid'`, span));
    assert.equal(p.free + p.paid, sum(p.days, "published"));
  });
  it("reviews", async () => {
    const r = await analytics.reviewStats(recent, recent.previous);
    for (const decision of ["approve", "request_changes", "reject"] as const) {
      const direct = `SELECT count(*) AS n FROM "review_decision" d JOIN "prompt_revision" r ON r."id" = d."revision_id"
        JOIN "prompt" p ON p."id" = r."prompt_id" JOIN "user" u ON u."id" = p."owner_id"
        WHERE d."decision" = $3 AND NOT p."is_seed" AND ${MEMBER} AND d."created_at" >= $1 AND d."created_at" < $2`;
      assert.equal(r[decision], await num(direct, [...span, decision]));
    }
  });
  it("stars", async () => {
    const s = await analytics.starStats(recent, recent.previous);
    const direct = `SELECT count(*) AS n FROM "star" s JOIN "user" u ON u."id" = s."user_id" JOIN "prompt" p ON p."id" = s."prompt_id"
      WHERE NOT p."is_seed" AND NOT (${STAFF}) AND s."created_at" >= $1 AND s."created_at" < $2`;
    assert.equal(sum(s.days, "stars"), await num(direct, span));
  });
});

describe("load", () => {
  it("turns a failed section into an error, not a zero, and logs no detail", async () => {
    const original = console.error;
    const lines: string[] = [];
    console.error = (...args: unknown[]) => void lines.push(args.join(" "));
    try {
      assert.deepEqual(await analytics.load("test", async () => { throw new Error("secret detail"); }), { ok: false });
    } finally {
      console.error = original;
    }
    assert.ok(lines.length === 1 && !lines[0].includes("secret detail"));
  });
});
