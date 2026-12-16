/**
 * The audit viewer's database functions through the same server code the pages
 * call, against a Neon TEST branch (never production).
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
const audit = await import("@/lib/server/audit");
const { parseAuditFilters } = await import("@/lib/audit/filters");

const pool = new pg.Pool({ connectionString: process.env.FIXTURE_DATABASE_URL ?? url, max: 3 });
const tag = `au${Date.now().toString(36)}`;
const U = { admin: `${tag}-adm`, superadmin: `${tag}-sup`, reviewer: `${tag}-rev`, other: `${tag}-oth`, plain: `${tag}-plain`, banned: `${tag}-ban` };
const roleOf: Record<string, string> = { [U.admin]: "admin", [U.superadmin]: "superadmin", [U.reviewer]: "reviewer", [U.other]: "reviewer", [U.banned]: "reviewer" };
// Target types are lower-case letters and underscores, so the test type is too.
const TYPE = `t_${tag}`.replace(/[0-9]/g, (digit) => "abcdefghij"[Number(digit)]);
const none = parseAuditFilters({});
const mine = (extra: Record<string, string> = {}) => parseAuditFilters({ targetType: TYPE, ...extra });

async function entry(actor: string | null, action: string, targetId: string, data: object = {}) {
  await pool.query(`INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data") VALUES ($1, $2, $3, $4, $5)`, [actor, action, TYPE, targetId, JSON.stringify(data)]);
}

before(async () => {
  for (const id of Object.values(U)) {
    await pool.query(
      `INSERT INTO "user" ("id", "name", "email", "email_verified", "role", "banned", "created_at", "updated_at") VALUES ($1, $1, $2, true, $3, $4, now(), now())`,
      [id, `${id}@audit-test.invalid`, roleOf[id] ?? "user", id === U.banned],
    );
  }
  await entry(U.reviewer, "review.approve", "r1", { note: "mine" });
  await entry(U.other, "review.reject", "r2", { token: "SHOULD-NOT-MATTER-HERE" });
  await entry(U.admin, "staff.invite", "a1", { role: "reviewer" });
  await entry(null, "system.job", "s1");
});

after(async () => {
  await pool.query(`DELETE FROM "admin_auth_event" WHERE "user_agent" = $1`, [`ua-${tag}`]).catch(() => {});
  await pool.query(`DELETE FROM "user" WHERE "id" = ANY($1)`, [Object.values(U)]).catch(() => {});
  await pool.end();
  await db.$disconnect();
});

const targets = async (who: string, filters = mine(), cursor = null as Parameters<typeof audit.listAudit>[2]) =>
  (await audit.listAudit(who, filters, cursor)).rows.map((row) => row.targetId);

describe("who sees what", () => {
  it("shows an admin and the superadmin everything, including entries with no actor", async () => {
    for (const who of [U.admin, U.superadmin]) {
      assert.deepEqual((await targets(who)).sort(), ["a1", "r1", "r2", "s1"], who);
    }
  });

  it("shows a reviewer only their own entries, whatever filter they send", async () => {
    assert.deepEqual(await targets(U.reviewer), ["r1"]);
    assert.deepEqual(await targets(U.reviewer, mine({ actor: U.other })), ["r1"], "asking for another person's entries still returns only their own");
    assert.deepEqual(await targets(U.reviewer, mine({ actor: U.reviewer })), ["r1"]);
    assert.deepEqual(await targets(U.reviewer, mine({ targetId: "r2" })), [], "even by exact target");
    assert.deepEqual(await targets(U.other), ["r2"]);
  });

  it("refuses a member and a banned reviewer outright", async () => {
    for (const who of [U.plain, U.banned, "nobody-at-all"]) {
      await assert.rejects(audit.listAudit(who, mine(), null), /prompy_admin_not_staff/, who);
      await assert.rejects(audit.listAuditActions(who), /prompy_admin_not_staff/, who);
    }
  });

  it("lists a reviewer's own action names only", async () => {
    const own = await audit.listAuditActions(U.reviewer);
    assert.ok(own.includes("review.approve") && !own.includes("staff.invite") && !own.includes("review.reject"));
    const all = await audit.listAuditActions(U.admin);
    assert.ok(all.includes("staff.invite") && all.includes("review.reject"));
  });

  it("shows names and handles, never an email", async () => {
    const rows = (await audit.listAudit(U.admin, mine(), null)).rows;
    assert.ok(rows.some((row) => row.actorName === U.admin));
    assert.ok(!JSON.stringify(rows).includes("audit-test.invalid"));
  });
});

describe("filters", () => {
  it("narrows by action, target and actor", async () => {
    assert.deepEqual(await targets(U.admin, mine({ action: "staff.invite" })), ["a1"]);
    assert.deepEqual(await targets(U.admin, mine({ targetId: "r2" })), ["r2"]);
    assert.deepEqual(await targets(U.admin, mine({ actor: U.reviewer })), ["r1"]);
    assert.deepEqual(await targets(U.admin, mine({ targetType: "no_such_type" })), []);
  });

  it("narrows by date: today includes them, yesterday and earlier does not", async () => {
    const today = new Date().toISOString().slice(0, 10);
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    assert.equal((await targets(U.admin, mine({ from: today, to: today }))).length, 4);
    assert.deepEqual(await targets(U.admin, mine({ to: yesterday })), []);
    assert.deepEqual(await targets(U.admin, mine({ from: "2999-01-01" })), []);
  });
});

describe("paging", () => {
  it("pages newest first by cursor with no gaps or repeats", async () => {
    await pool.query(
      `INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
       SELECT $1, 'test.page', $2, 'p' || g, '{}'::jsonb FROM generate_series(1, 55) g`,
      [U.admin, `${TYPE}_page`],
    );
    const filters = parseAuditFilters({ targetType: `${TYPE}_page` });
    const first = await audit.listAudit(U.admin, filters, null);
    assert.equal(first.rows.length, 50);
    assert.ok(first.next);
    const second = await audit.listAudit(U.admin, filters, first.next);
    assert.equal(second.rows.length, 5);
    assert.equal(second.next, null);
    const ids = [...first.rows, ...second.rows].map((row) => BigInt(row.id));
    assert.equal(new Set(ids).size, 55, "no repeats");
    assert.ok(ids.every((id, i) => i === 0 || ids[i - 1] > id), "newest first");
  });
});

describe("staff sign-in events", () => {
  it("shows them to admins only, with unknown logins as a short hash", async () => {
    await pool.query(
      `INSERT INTO "admin_auth_event" ("id", "event_type", "identifier_hash", "ip_address", "user_agent", "reason")
       VALUES (uuidv7(), 'password_failed', $1, '203.0.113.9', $2, 'unknown_login')`,
      ["a".repeat(64), `ua-${tag}`],
    );
    const none_ = { eventType: "password_failed", person: null, from: null, to: null };
    const rows = (await audit.listAuthEvents(U.admin, none_, null)).rows.filter((row) => row.userAgent === `ua-${tag}`);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].identifier, "a".repeat(10));
    assert.equal(rows[0].person, null);
    for (const who of [U.reviewer, U.plain, U.banned]) await assert.rejects(audit.listAuthEvents(who, none_, null), /prompy_admin_not_admin/, who);
  });
});

describe("export", () => {
  it("returns the filtered rows to an admin and writes exactly one audit.export entry", async () => {
    const before = (await pool.query(`SELECT count(*)::int n FROM "audit_log" WHERE "action" = 'audit.export' AND "actor_id" = $1`, [U.admin])).rows[0].n;
    const result = await audit.exportAudit(U.admin, mine());
    assert.equal(result?.rows, 4);
    assert.ok(result!.csv.startsWith("time (UTC),"));
    assert.ok(result!.csv.includes("review.approve"));
    const entries = await pool.query(`SELECT "data" FROM "audit_log" WHERE "action" = 'audit.export' AND "actor_id" = $1 ORDER BY "id" DESC`, [U.admin]);
    assert.equal(entries.rowCount, before + 1);
    assert.equal(entries.rows[0].data.rows, 4);
    assert.equal(entries.rows[0].data.targetType, TYPE);
  });

  it("refuses a reviewer, a member and a banned reviewer, and writes no export entry", async () => {
    for (const who of [U.reviewer, U.plain, U.banned]) await assert.rejects(audit.exportAudit(who, mine()), /prompy_admin_not_admin/, who);
    assert.equal((await pool.query(`SELECT 1 FROM "audit_log" WHERE "action" = 'audit.export' AND "actor_id" = ANY($1)`, [[U.reviewer, U.plain, U.banned]])).rowCount, 0);
  });

  it("is capped at 5,000 rows and cuts long details", async () => {
    await pool.query(
      `INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
       SELECT $1, 'test.cap', $2, 'c' || g, jsonb_build_object('long', repeat('x', 1000)) FROM generate_series(1, 5010) g`,
      [U.admin, `${TYPE}_cap`],
    );
    const result = await audit.exportAudit(U.admin, parseAuditFilters({ targetType: `${TYPE}_cap` }));
    assert.equal(result?.rows, 5000);
    assert.ok(!result!.csv.includes("x".repeat(400)), "details are cut at 300 characters");
    assert.ok(result!.csv.length < audit.EXPORT_MAX_CHARS);
  });

  it("shows up in the log it exports", async () => {
    const rows = (await audit.listAudit(U.admin, parseAuditFilters({ action: "audit.export", actor: U.admin }), null)).rows;
    assert.ok(rows.length >= 1);
    assert.equal(rows[0].targetType, "audit_log");
  });
});
