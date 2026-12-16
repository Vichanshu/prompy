/**
 * Ban, unban, sign out everywhere and the official mark, through the same server
 * code the actions call, against a Neon TEST branch (never production).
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
const { userErrorKey } = await import("@/lib/users/actions");

const pool = new pg.Pool({ connectionString: process.env.FIXTURE_DATABASE_URL ?? url, max: 3 });
const tag = `ua${Date.now().toString(36)}`;
const U = {
  admin: `${tag}-adm`, admin2: `${tag}-adm2`, superadmin: `${tag}-sup`, superadmin2: `${tag}-sup2`, reviewer: `${tag}-rev`, plain: `${tag}-plain`,
  bannedAdmin: `${tag}-badm`, m1: `${tag}-m1`, m2: `${tag}-m2`, m3: `${tag}-m3`, m4: `${tag}-m4`, noProfile: `${tag}-nop`, staff2: `${tag}-st2`, staff3: `${tag}-st3`, m5: `${tag}-m5`,
};
const roleOf: Record<string, string> = { [U.admin]: "admin", [U.admin2]: "admin", [U.superadmin]: "superadmin", [U.superadmin2]: "superadmin", [U.reviewer]: "reviewer", [U.bannedAdmin]: "admin", [U.staff2]: "reviewer", [U.staff3]: "reviewer" };
const DAY = 86_400_000;
const future = (days: number) => new Date(Date.now() + days * DAY);

/** Unban the way the confirm page does: with the version of the ban the admin was shown. */
const unban = async (actorId: string, targetId: string, note: string | null) =>
  users.unbanUser({ actorId, targetId, note, banVersion: (await users.getBanVersion(U.superadmin, targetId)) ?? "0".repeat(32) });

const refusal = (promise: Promise<unknown>) => promise.then(() => "", (error: unknown) => userErrorKey(error) ?? String((error as Error).message));
const row = async (id: string) =>
  (await pool.query(`SELECT "banned", "ban_reason", "ban_expires" FROM "user" WHERE "id" = $1`, [id])).rows[0] as { banned: boolean; ban_reason: string | null; ban_expires: Date | null };
const sessions = async (id: string) => (await pool.query(`SELECT count(*)::int n FROM "session" WHERE "user_id" = $1`, [id])).rows[0].n as number;
const audit = async (action: string, target: string) =>
  (await pool.query(`SELECT "actor_id", "data" FROM "audit_log" WHERE "action" = $1 AND "target_id" = $2 ORDER BY "id"`, [action, target])).rows;
const addSessions = async (id: string, count: number) => {
  for (let i = 0; i < count; i += 1) {
    await pool.query(`INSERT INTO "session" ("id", "expires_at", "token", "user_id", "updated_at") VALUES ($1, now() + interval '1 day', $2, $3, now())`, [`${tag}-${id.slice(-5)}-s${i}`, `${tag}-tok-${id}-${i}`, id, ]);
  }
};

before(async () => {
  for (const id of Object.values(U)) {
    await pool.query(
      `INSERT INTO "user" ("id", "name", "email", "email_verified", "role", "banned", "created_at", "updated_at") VALUES ($1, $1, $2, true, $3, $4, now(), now())`,
      [id, `${id}@actions-test.invalid`, roleOf[id] ?? "user", id === U.bannedAdmin || id === U.staff3],
    );
    if (id === U.staff3) await pool.query(`UPDATE "user" SET "ban_reason" = 'old', "ban_expires" = now() - interval '1 day' WHERE "id" = $1`, [id]);
    if (id !== U.noProfile) await pool.query(`INSERT INTO "profile" ("user_id", "handle", "display_name", "updated_at") VALUES ($1, $2, $1, now())`, [id, `h${tag}${id.slice(-4)}`.replace(/[^a-z0-9]/gi, "").toLowerCase().slice(0, 20)]);
  }
});

after(async () => {
  await pool.query(`DELETE FROM "admin_user" WHERE "prompy_user_id" LIKE $1`, [`${tag}%`]).catch(() => {});
  await pool.query(`DELETE FROM "user" WHERE "id" LIKE $1`, [`${tag}%`]).catch(() => {});
  await pool.end();
  await db.$disconnect();
});

describe("ban", () => {
  it("bans with a reason, ends every session, and writes the audit entry", async () => {
    await addSessions(U.m1, 3);
    const ended = await users.banUser({ actorId: U.admin, targetId: U.m1, reason: "  Spam links  ", expires: future(7) });
    assert.equal(ended, 3);
    const after = await row(U.m1);
    assert.equal(after.banned, true);
    assert.equal(after.ban_reason, "Spam links", "trimmed");
    assert.ok(after.ban_expires && after.ban_expires.getTime() > Date.now());
    assert.equal(await sessions(U.m1), 0);
    const entries = await audit("user.ban", U.m1);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].actor_id, U.admin);
    assert.equal(entries[0].data.sessionsEnded, 3);
    assert.equal(entries[0].data.reason, "Spam links");
  });

  it("a permanent ban has no end, and the directory reads it as banned now", async () => {
    await users.banUser({ actorId: U.superadmin, targetId: U.m2, reason: "Abuse", expires: null });
    assert.equal((await row(U.m2)).ban_expires, null);
    const view = await users.getUser(U.m2);
    assert.deepEqual([view?.banned, view?.bannedNow], [true, true]);
  });

  it("refuses a second ban while one is active, as stale", async () => {
    assert.equal(await refusal(users.banUser({ actorId: U.admin, targetId: U.m1, reason: "again", expires: null })), "user_already_banned");
    assert.equal((await audit("user.ban", U.m1)).length, 1, "no second audit row");
  });

  it("needs a reason of at most 500 characters and a sensible end", async () => {
    for (const [reason, expires, expected] of [
      ["", future(1), "user_reason_required"], ["   ", future(1), "user_reason_required"],
      ["x".repeat(501), future(1), "user_reason_too_long"],
      ["ok", new Date(Date.now() - 1000), "user_bad_expiry"], ["ok", future(400), "user_bad_expiry"],
    ] as const) {
      assert.equal(await refusal(users.banUser({ actorId: U.admin, targetId: U.m3, reason, expires })), expected, `${reason.slice(0, 5)}`);
    }
    assert.equal((await row(U.m3)).banned, false);
    assert.equal((await audit("user.ban", U.m3)).length, 0);
    assert.equal(await refusal(users.banUser({ actorId: U.admin, targetId: U.m3, reason: "x".repeat(500), expires: future(365) })), "", "500 characters and a year are allowed");
  });

  it("an expired ban no longer counts as banned now, and can be banned again", async () => {
    await pool.query(`UPDATE "user" SET "banned" = true, "ban_reason" = 'old', "ban_expires" = now() - interval '1 day' WHERE "id" = $1`, [U.m4]);
    const view = await users.getUser(U.m4);
    assert.deepEqual([view?.banned, view?.bannedNow], [true, false]);
    assert.equal(await refusal(users.banUser({ actorId: U.admin, targetId: U.m4, reason: "again", expires: null })), "");
  });
});

describe("who may act on whom", () => {
  it("refuses a reviewer, a member, a banned admin and an unknown actor", async () => {
    for (const actor of [U.reviewer, U.plain, U.bannedAdmin, `${tag}-ghost`]) {
      assert.match(await refusal(users.banUser({ actorId: actor, targetId: U.plain, reason: "x", expires: null })), /prompy_admin_not_admin/, actor);
      assert.match(await refusal(users.signOutUser({ actorId: actor, targetId: U.plain, reason: null })), /prompy_admin_not_admin/, actor);
      assert.match(await refusal(unban(actor, U.plain, null)), /prompy_admin_not_admin/, actor);
      assert.match(await refusal(users.setOfficial({ actorId: actor, targetId: U.plain, official: true })), /prompy_admin_not_admin/, actor);
    }
    assert.equal((await audit("user.ban", U.plain)).length, 0);
  });

  it("nobody acts on their own account", async () => {
    for (const who of [U.admin, U.superadmin]) {
      assert.equal(await refusal(users.banUser({ actorId: who, targetId: who, reason: "x", expires: null })), "user_self");
      assert.equal(await refusal(users.signOutUser({ actorId: who, targetId: who, reason: null })), "user_self");
      assert.equal(await refusal(users.setOfficial({ actorId: who, targetId: who, official: true })), "user_self");
    }
  });

  it("the superadmin account cannot be banned or signed out, by anyone", async () => {
    for (const actor of [U.admin, U.superadmin2]) {
      assert.equal(await refusal(users.banUser({ actorId: actor, targetId: U.superadmin, reason: "x", expires: null })), "user_superadmin_fixed", actor);
      assert.equal(await refusal(users.signOutUser({ actorId: actor, targetId: U.superadmin, reason: null })), "user_superadmin_fixed", actor);
    }
    assert.equal((await row(U.superadmin)).banned, false);
  });

  it("an admin cannot ban or sign out staff, but the superadmin can", async () => {
    for (const target of [U.reviewer, U.admin2]) {
      assert.equal(await refusal(users.banUser({ actorId: U.admin, targetId: target, reason: "x", expires: null })), "user_staff_target", target);
      assert.equal(await refusal(users.signOutUser({ actorId: U.admin, targetId: target, reason: null })), "user_staff_target", target);
      assert.equal((await row(target)).banned, false);
    }
    assert.equal(await refusal(users.banUser({ actorId: U.superadmin, targetId: U.reviewer, reason: "left the team", expires: null })), "");
    assert.equal((await row(U.reviewer)).banned, true);
    assert.equal(await refusal(unban(U.admin, U.reviewer, null)), "user_staff_target", "an admin cannot unban staff either");
    assert.equal(await refusal(unban(U.superadmin, U.reviewer, null)), "");
  });

  it("banning a staff member also ends their admin-site sessions", async () => {
    const admin = (await pool.query(
      `INSERT INTO "admin_user" ("id", "name", "email", "prompy_user_id", "updated_at") VALUES ($1, 'Staff', $2, $3, now()) RETURNING "id"`,
      [`${tag}-au`, `${tag}-au@actions-test.invalid`, U.admin2],
    )).rows[0].id as string;
    await pool.query(`INSERT INTO "admin_session" ("id", "expires_at", "token", "user_id", "updated_at") VALUES ($1, now() + interval '1 hour', $2, $3, now())`, [`${tag}-as`, `${tag}-atok`, admin]);
    await users.banUser({ actorId: U.superadmin, targetId: U.admin2, reason: "test", expires: null });
    assert.equal((await pool.query(`SELECT 1 FROM "admin_session" WHERE "user_id" = $1`, [admin])).rowCount, 0);
  });

  it("an unknown target is reported as not found", async () => {
    assert.equal(await refusal(users.banUser({ actorId: U.admin, targetId: `${tag}-nobody`, reason: "x", expires: null })), "account_not_found");
  });
});

/** A staff login with one live admin-site session, linked to the given member account. */
async function adminSessionFor(memberId: string, label: string) {
  const adminId = (await pool.query(
    `INSERT INTO "admin_user" ("id", "name", "email", "prompy_user_id", "updated_at") VALUES ($1, 'Staff', $2, $3, now()) RETURNING "id"`,
    [`${tag}-au-${label}`, `${tag}-au-${label}@actions-test.invalid`, memberId],
  )).rows[0].id as string;
  await pool.query(`INSERT INTO "admin_session" ("id", "expires_at", "token", "user_id", "updated_at") VALUES ($1, now() + interval '1 hour', $2, $3, now())`, [`${tag}-as-${label}`, `${tag}-atok-${label}`, adminId]);
  return adminId;
}
const adminSessions = async (adminId: string) => (await pool.query(`SELECT count(*)::int n FROM "admin_session" WHERE "user_id" = $1`, [adminId])).rows[0].n as number;

describe("admin-site sessions of staff accounts", () => {
  it("signing a staff account out ends its admin-site session too", async () => {
    const adminId = await adminSessionFor(U.staff2, "so");
    assert.equal(await adminSessions(adminId), 1);
    await addSessions(U.staff2, 1);
    await users.signOutUser({ actorId: U.superadmin, targetId: U.staff2, reason: "test" });
    assert.equal(await adminSessions(adminId), 0, "the retained admin cookie no longer has a session behind it");
    assert.equal(await sessions(U.staff2), 0);
    assert.equal((await audit("user.sign_out", U.staff2))[0].data.adminSessionsEnded, 1);
  });

  it("a new ban over an expired one also ends the admin-site session (the trigger would not fire)", async () => {
    const adminId = await adminSessionFor(U.staff3, "reban");
    assert.deepEqual([(await row(U.staff3)).banned, (await users.getUser(U.staff3))?.bannedNow], [true, false], "banned flag already true, ban expired");
    await users.banUser({ actorId: U.superadmin, targetId: U.staff3, reason: "second ban", expires: null });
    assert.equal(await adminSessions(adminId), 0);
  });
});

describe("unban is bound to the ban that was shown", () => {
  it("refuses a confirmation made for a ban that another admin replaced, and keeps the new ban", async () => {
    await users.banUser({ actorId: U.admin, targetId: U.m5, reason: "first reason", expires: future(5) });
    const shown = await users.getBanVersion(U.admin, U.m5);
    assert.match(shown ?? "", /^[0-9a-f]{32}$/);
    // Another admin lets it lapse and bans again with a different reason.
    await pool.query(`UPDATE "user" SET "ban_expires" = now() - interval '1 minute' WHERE "id" = $1`, [U.m5]);
    await users.banUser({ actorId: U.superadmin, targetId: U.m5, reason: "second reason", expires: null });
    const now = await users.getBanVersion(U.admin, U.m5);
    assert.notEqual(now, shown);

    assert.equal(await refusal(users.unbanUser({ actorId: U.admin, targetId: U.m5, note: null, banVersion: shown! })), "user_ban_changed");
    assert.equal((await row(U.m5)).ban_reason, "second reason", "the new ban is untouched");
    assert.equal((await audit("user.unban", U.m5)).length, 0);
    assert.equal(await refusal(users.unbanUser({ actorId: U.admin, targetId: U.m5, note: null, banVersion: now! })), "", "the current ban can be lifted");
    assert.equal((await row(U.m5)).banned, false);
    assert.equal(await users.getBanVersion(U.admin, U.m5), null, "no version once unbanned");
  });

  it("only admins can read a ban version or use the bound unban", async () => {
    for (const who of [U.reviewer, U.plain]) {
      assert.match(await refusal(users.getBanVersion(who, U.m1)), /prompy_admin_not_admin/);
      assert.match(await refusal(users.unbanUser({ actorId: who, targetId: U.m1, note: null, banVersion: "0".repeat(32) })), /prompy_admin_not_admin/);
    }
  });
});

describe("unban", () => {
  it("clears the ban and records what it was", async () => {
    await unban(U.admin, U.m1, "  Appeal accepted ");
    const after = await row(U.m1);
    assert.deepEqual([after.banned, after.ban_reason, after.ban_expires], [false, null, null]);
    const entries = await audit("user.unban", U.m1);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].data.note, "Appeal accepted");
    assert.equal(entries[0].data.wasReason, "Spam links");
    assert.equal((await users.getUser(U.m1))?.bannedNow, false);
  });
  it("refuses unbanning someone who is not banned, and notes over 500 characters", async () => {
    assert.equal(await refusal(unban(U.admin, U.m1, null)), "user_not_banned");
    assert.equal(await refusal(unban(U.admin, U.m2, "x".repeat(501))), "user_reason_too_long");
    assert.equal((await row(U.m2)).banned, true);
  });
  it("can clear a ban that has already expired", async () => {
    await pool.query(`UPDATE "user" SET "ban_expires" = now() - interval '1 hour' WHERE "id" = $1`, [U.m4]);
    assert.equal(await refusal(unban(U.admin, U.m4, null)), "");
    assert.equal((await row(U.m4)).banned, false);
  });
});

describe("sign out everywhere", () => {
  it("ends every session without banning, and records how many", async () => {
    await addSessions(U.plain, 2);
    const ended = await users.signOutUser({ actorId: U.admin, targetId: U.plain, reason: "Lost phone" });
    assert.equal(ended, 2);
    assert.equal(await sessions(U.plain), 0);
    assert.equal((await row(U.plain)).banned, false);
    const entries = await audit("user.sign_out", U.plain);
    assert.equal(entries.length, 1);
    assert.deepEqual([entries[0].data.sessionsEnded, entries[0].data.reason], [2, "Lost phone"]);
    assert.equal(await users.signOutUser({ actorId: U.admin, targetId: U.plain, reason: null }), 0, "none left is fine");
  });
  it("refuses a reason over 500 characters", async () => {
    assert.equal(await refusal(users.signOutUser({ actorId: U.admin, targetId: U.plain, reason: "x".repeat(501) })), "user_reason_too_long");
  });
});

describe("the official mark", () => {
  it("turns on and off, audited, and refuses no change", async () => {
    await users.setOfficial({ actorId: U.admin, targetId: U.m3, official: true });
    assert.equal((await users.getUser(U.m3))?.isOfficial, true);
    assert.equal(await refusal(users.setOfficial({ actorId: U.admin, targetId: U.m3, official: true })), "user_unchanged");
    await users.setOfficial({ actorId: U.superadmin, targetId: U.m3, official: false });
    assert.equal((await users.getUser(U.m3))?.isOfficial, false);
    const entries = await audit("user.set_official", U.m3);
    assert.deepEqual(entries.map((e) => e.data.official), [true, false]);
  });
  it("needs a profile and an existing account", async () => {
    assert.equal(await refusal(users.setOfficial({ actorId: U.admin, targetId: U.noProfile, official: true })), "user_no_profile");
    assert.equal(await refusal(users.setOfficial({ actorId: U.admin, targetId: `${tag}-ghost`, official: true })), "account_not_found");
  });
});
