/**
 * The user directory and user page reads, through the same server code the
 * pages call, against a Neon TEST branch (never production).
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
const users = await import("@/lib/server/users");
const { parseUserFilters } = await import("@/lib/users/filters");

const pool = new pg.Pool({ connectionString: process.env.FIXTURE_DATABASE_URL ?? url, max: 3 });
const tag = `us${Date.now().toString(36)}`;
const U = {
  admin: `${tag}-adm`, reviewer: `${tag}-rev`, plain: `${tag}-plain`,
  both: `${tag}-both`, // email/password and Google
  banned: `${tag}-banned`, expired: `${tag}-expired`, never: `${tag}-never`,
  fan: `${tag}-fan`, unverified: `${tag}-unver`,
};
const roleOf: Record<string, string> = { [U.admin]: "admin", [U.reviewer]: "reviewer" };
const handle = (id: string) => `h${tag}${id.slice(-4)}`.replace(/[^a-z0-9]/gi, "").slice(0, 20).toLowerCase();
const find = (extra: Record<string, string> = {}) => parseUserFilters({ q: tag, ...extra });
const ids = async (filters = find()) => {
  const out: string[] = [];
  let after = filters.after;
  for (let page = 0; page < 100; page += 1) {
    const result = await users.listUsers({ ...filters, after });
    out.push(...result.rows.map((row) => row.userId));
    if (!result.next) break;
    after = result.next;
  }
  return out.filter((id) => id.startsWith(tag));
};

before(async () => {
  const day = (offset: number) => new Date(Date.now() - offset * 86_400_000);
  for (const id of Object.values(U)) {
    const banned = id === U.banned || id === U.expired;
    await pool.query(
      `INSERT INTO "user" ("id", "name", "email", "email_verified", "role", "banned", "ban_reason", "ban_expires", "created_at", "updated_at")
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, now())`,
      [id, `Name ${id}`, `${id}@users-test.invalid`, id !== U.unverified, roleOf[id] ?? "user", banned,
        banned ? "test reason" : null, id === U.expired ? day(2) : id === U.banned ? new Date(Date.now() + 86_400_000 * 30) : null, id === U.never ? day(40) : day(1)],
    );
    await pool.query(`INSERT INTO "profile" ("user_id", "handle", "display_name", "updated_at") VALUES ($1, $2, $3, now())`, [id, handle(id), `Display ${id.slice(-6)}`]);
  }
  await pool.query(`INSERT INTO "account" ("id", "account_id", "provider_id", "user_id", "password", "access_token", "created_at", "updated_at") VALUES ($1, $2, 'credential', $3, 'SECRET-HASH', NULL, now(), now())`, [`${tag}-a1`, U.both, U.both]);
  await pool.query(`INSERT INTO "account" ("id", "account_id", "provider_id", "user_id", "access_token", "refresh_token", "created_at", "updated_at") VALUES ($1, $2, 'google', $3, 'SECRET-ACCESS', 'SECRET-REFRESH', now(), now())`, [`${tag}-a2`, `g-${tag}`, U.both]);
  await pool.query(`INSERT INTO "account" ("id", "account_id", "provider_id", "user_id", "created_at", "updated_at") VALUES ($1, $2, 'github', $3, now(), now())`, [`${tag}-a3`, `gh-${tag}`, U.never]);
  await pool.query(
    `INSERT INTO "session" ("id", "expires_at", "token", "ip_address", "user_agent", "user_id", "updated_at") VALUES ($1, now() + interval '1 day', $2, '203.0.113.7', 'TestBrowser/1', $3, now())`,
    [`${tag}-s1`, `SECRET-TOKEN-${tag}`, U.both],
  );
  await pool.query(`INSERT INTO "follow" ("follower_id", "followee_id") VALUES ($1, $2), ($2, $3)`, [U.fan, U.both, U.never]);
});

after(async () => {
  const prompts = (await pool.query(`SELECT "id" FROM "prompt" WHERE "owner_id" LIKE $1`, [`${tag}%`])).rows.map((row) => row.id);
  await pool.query(`DELETE FROM "prompt" WHERE "id" = ANY($1)`, [prompts]).catch(() => {});
  await pool.query(`DELETE FROM "user" WHERE "id" LIKE $1`, [`${tag}%`]).catch(() => {});
  await pool.end();
  await db.$disconnect();
});

describe("directory search and filters", () => {
  it("finds users by email, name, handle and exact id, case-insensitively", async () => {
    assert.equal((await ids(parseUserFilters({ q: `${U.plain}@USERS-test` }))).join(), U.plain);
    assert.ok((await ids(parseUserFilters({ q: `Name ${U.both}`.toUpperCase() }))).includes(U.both));
    assert.ok((await ids(parseUserFilters({ q: handle(U.both) }))).includes(U.both));
    assert.equal((await ids(parseUserFilters({ q: U.reviewer }))).join(), U.reviewer, "by id");
    assert.equal((await ids(parseUserFilters({ q: `${tag}-nobody-at-all` }))).length, 0);
  });

  it("treats % and _ as plain characters", async () => {
    assert.equal((await users.listUsers(parseUserFilters({ q: "%%" }))).rows.length, 0, "no match-everything wildcard");
    assert.equal((await ids(parseUserFilters({ q: `${tag}%` }))).length, 0);
  });

  it("filters by role", async () => {
    assert.deepEqual((await ids(find({ role: "admin" }))), [U.admin]);
    assert.deepEqual((await ids(find({ role: "reviewer" }))), [U.reviewer]);
    assert.ok((await ids(find({ role: "user" }))).includes(U.plain));
    assert.ok(!(await ids(find({ role: "user" }))).includes(U.admin));
  });

  it("separates banned now, ban expired and never banned", async () => {
    assert.deepEqual(await ids(find({ ban: "now" })), [U.banned]);
    assert.deepEqual(await ids(find({ ban: "expired" })), [U.expired]);
    const never = await ids(find({ ban: "never" }));
    assert.ok(never.includes(U.plain) && !never.includes(U.banned) && !never.includes(U.expired));
  });

  it("filters by verified email", async () => {
    assert.deepEqual(await ids(find({ verified: "no" })), [U.unverified]);
    assert.ok(!(await ids(find({ verified: "yes" }))).includes(U.unverified));
  });

  it("filters by login method, including a user with two", async () => {
    assert.deepEqual(await ids(find({ method: "credential" })), [U.both]);
    assert.deepEqual(await ids(find({ method: "google" })), [U.both]);
    assert.deepEqual(await ids(find({ method: "github" })), [U.never]);
  });

  it("filters by sign-up date", async () => {
    const dayText = (offset: number) => new Date(Date.now() - offset * 86_400_000).toISOString().slice(0, 10);
    const recent = await ids(find({ from: dayText(5) }));
    assert.ok(recent.includes(U.plain) && !recent.includes(U.never));
    assert.deepEqual(await ids(find({ to: dayText(30) })), [U.never]);
  });

  it("filters by having published prompts", async () => {
    const prompt = (await pool.query(`INSERT INTO "prompt" ("id", "slug", "owner_id", "updated_at") VALUES (uuidv7(), $1, $2, now()) RETURNING "id"`, [`${tag}-pub`, U.reviewer])).rows[0].id;
    const rev = (await pool.query(`INSERT INTO "prompt_revision" ("id", "prompt_id", "version", "title", "summary", "content_hash", "updated_at") VALUES (uuidv7(), $1, 1, 'Pub', 's', $2, now()) RETURNING "id"`, [prompt, `${tag}-h`])).rows[0].id;
    await pool.query(`UPDATE "prompt_revision" SET "state" = 'submitted', "submitted_at" = now() WHERE "id" = $1`, [rev]);
    await pool.query(`UPDATE "prompt" SET "status" = 'submitted', "visibility" = 'public' WHERE "id" = $1`, [prompt]);
    assert.equal((await ids(find({ published: "yes" }))).includes(U.reviewer), false, "waiting for review is not published");
    await pool.query(`SELECT "prompy_review_approve"($1, $2, NULL)`, [rev, U.admin]);
    assert.deepEqual(await ids(find({ published: "yes" })), [U.reviewer]);
  });

  it("pages newest first with no gaps or repeats", async () => {
    const all = await ids();
    assert.equal(new Set(all).size, all.length);
    assert.equal(all.length, Object.keys(U).length);
    const first = await users.listUsers({ ...find(), after: null });
    assert.ok(first.rows.every((row, i) => i === 0 || first.rows[i - 1].createdAt >= row.createdAt), "newest first");
  });
});

describe("the user page", () => {
  it("shows a user with two login methods, without any password or token", async () => {
    const parts = await users.getUserParts(U.both);
    assert.deepEqual(parts.methods.map((m) => m.provider).sort(), ["credential", "google"]);
    assert.equal(parts.methods.find((m) => m.provider === "credential")?.hasPassword, true);
    assert.equal(parts.methods.find((m) => m.provider === "google")?.hasPassword, false);
    const text = JSON.stringify([await users.getUser(U.both), parts]);
    for (const secret of ["SECRET-HASH", "SECRET-ACCESS", "SECRET-REFRESH", "SECRET-TOKEN"]) assert.ok(!text.includes(secret), secret);
  });

  it("shows sessions with address and browser but never the token", async () => {
    const parts = await users.getUserParts(U.both);
    assert.equal(parts.sessions.length, 1);
    assert.equal(parts.sessions[0].ip, "203.0.113.7");
    assert.equal(parts.sessions[0].userAgent, "TestBrowser/1");
    assert.equal(parts.sessions[0].active, true);
    assert.equal((await users.getUser(U.both))?.activeSessions, 1);
  });

  it("shows follow lists by handle and name", async () => {
    const parts = await users.getUserParts(U.both);
    assert.deepEqual(parts.followers.map((f) => f.handle), [handle(U.fan)]);
    assert.deepEqual(parts.following.map((f) => f.handle), [handle(U.never)]);
    assert.equal((await users.getUser(U.both))?.followerCount, 1);
  });

  it("describes the three ban states", async () => {
    const now = await users.getUser(U.banned);
    const expired = await users.getUser(U.expired);
    const never = await users.getUser(U.never);
    assert.deepEqual([now?.banned, now?.bannedNow], [true, true]);
    assert.deepEqual([expired?.banned, expired?.bannedNow], [true, false]);
    assert.deepEqual([never?.banned, never?.bannedNow], [false, false]);
    assert.equal(now?.banReason, "test reason");
  });

  it("counts prompts in every status, so none is invisible", async () => {
    const owner = U.fan;
    const make = async (status: string, staff = false) => {
      const id = (await pool.query(`INSERT INTO "prompt" ("id", "slug", "owner_id", "updated_at") VALUES (uuidv7(), $1, $2, now()) RETURNING "id"`, [`${tag}-${status}-${staff}`.replace(/_/g, "-"), owner])).rows[0].id;
      return id as string;
    };
    await make("draft");
    const submitted = await make("submitted");
    await pool.query(`UPDATE "prompt" SET "status" = 'submitted', "visibility" = 'public' WHERE "id" = $1`, [submitted]);
    for (const status of ["changes_requested", "rejected"]) {
      // The status machine only allows these through the review functions.
      const id = await make(status);
      const rev = (await pool.query(`INSERT INTO "prompt_revision" ("id", "prompt_id", "version", "title", "summary", "content_hash", "updated_at") VALUES (uuidv7(), $1, 1, $2, 's', $3, now()) RETURNING "id"`, [id, status, `${tag}-h-${status}`])).rows[0].id;
      await pool.query(`UPDATE "prompt" SET "status" = 'submitted', "visibility" = 'public' WHERE "id" = $1`, [id]);
      await pool.query(`UPDATE "prompt_revision" SET "state" = 'submitted', "submitted_at" = now() WHERE "id" = $1`, [rev]);
      await pool.query(`SELECT "prompy_review_${status === "rejected" ? "reject" : "request_changes"}"($1, $2, 'note', NULL)`, [rev, U.admin]);
    }
    // Archiving is only possible from published, so these two are approved first.
    const publish = async (id: string, label: string) => {
      const rev = (await pool.query(`INSERT INTO "prompt_revision" ("id", "prompt_id", "version", "title", "summary", "content_hash", "updated_at") VALUES (uuidv7(), $1, 1, $2, 's', $3, now()) RETURNING "id"`, [id, label, `${tag}-h-${label}`])).rows[0].id;
      await pool.query(`UPDATE "prompt" SET "status" = 'submitted', "visibility" = 'public' WHERE "id" = $1`, [id]);
      await pool.query(`UPDATE "prompt_revision" SET "state" = 'submitted', "submitted_at" = now() WHERE "id" = $1`, [rev]);
      await pool.query(`SELECT "prompy_review_approve"($1, $2, NULL)`, [rev, U.admin]);
    };
    const archived = await make("archived");
    await publish(archived, "owner-archived");
    await pool.query(`UPDATE "prompt" SET "status" = 'archived', "archived_at" = now() WHERE "id" = $1`, [archived]);
    const takedown = await make("archived", true);
    await publish(takedown, "staff-takedown");
    await pool.query(`SELECT "prompy_moderation_archive"($1, $2, 'test')`, [takedown, U.admin]);
    const live = await make("published");
    await publish(live, "live");

    const parts = await users.getUserParts(owner);
    const counts = Object.fromEntries(parts.promptCounts.map((row) => [row.status, row.count]));
    assert.equal(counts.draft, 1);
    assert.equal(counts.submitted, 1);
    assert.equal(counts.published, 1);
    assert.equal(counts.changes_requested, 1);
    assert.equal(counts.rejected, 1);
    assert.equal(counts.archived, 1, "archived by the owner");
    assert.equal(counts.staff_takedown, 1, "taken down by staff is its own count");
    const total = parts.promptCounts.reduce((sum, row) => sum + row.count, 0);
    assert.equal(total, (await users.getUser(owner))?.promptsTotal, "every prompt is in some count");
    assert.equal(parts.prompts.length, total);
    assert.ok(parts.prompts.some((p) => p.staffTakedown));
  });

  it("returns nothing for a user that does not exist", async () => {
    assert.equal(await users.getUser(`${tag}-nope`), null);
    const parts = await users.getUserParts(`${tag}-nope`);
    assert.deepEqual([parts.methods.length, parts.sessions.length, parts.prompts.length, parts.orders.length, parts.reportsFiled], [0, 0, 0, 0, 0]);
  });
});

describe("opening a page is audited", () => {
  it("writes one user.view entry for an admin, and refuses a reviewer and a member", async () => {
    await users.recordUserView(U.admin, U.both);
    const rows = (await pool.query(`SELECT "actor_id", "target_type" FROM "audit_log" WHERE "action" = 'user.view' AND "target_id" = $1`, [U.both])).rows;
    assert.equal(rows.length, 1);
    assert.deepEqual([rows[0].actor_id, rows[0].target_type], [U.admin, "user"]);
    for (const who of [U.reviewer, U.plain]) await assert.rejects(users.recordUserView(who, U.both), /prompy_admin_not_admin/, who);
    await assert.rejects(users.recordUserView(U.admin, `${tag}-nope`), /prompy_admin_not_found/);
    assert.equal((await pool.query(`SELECT 1 FROM "audit_log" WHERE "action" = 'user.view' AND "target_id" = $1`, [U.both])).rowCount, 1, "refusals wrote nothing");
  });
});
