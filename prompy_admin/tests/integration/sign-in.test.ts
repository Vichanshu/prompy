/**
 * End-to-end test of staff sign-in against a Neon TEST branch (never production):
 * real Better Auth, real database, and a stubbed email provider that captures the code.
 * Run: DATABASE_URL=<test branch> npm run test:db
 * To run the site code as the limited role (what production does), set DATABASE_URL to the
 * prompy_admin_site connection and FIXTURE_DATABASE_URL to the owner's: the owner only builds
 * and removes the test accounts.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import pg from "pg";

process.env.ADMIN_AUTH_SECRET = "test-secret-".padEnd(48, "x");
process.env.ADMIN_URL = "http://localhost:3100";
process.env.RESEND_API_KEY = "re_test_stub";
process.env.ADMIN_EMAIL_FROM = "Prompy Admin <no-reply@prompy.test>";
process.env.ADMIN_DB_ENVIRONMENT = "test";

const sent: { to: string; subject: string; text: string }[] = [];
/** Lockout alerts to the admins (issue #57) go out in the background; they are kept apart so they never count as sign-in mail. */
const alertMail: { to: string; subject: string; text: string }[] = [];
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  if (String(input).startsWith("https://api.resend.com/")) {
    const body = JSON.parse(String(init?.body));
    (/login was locked/.test(body.subject) ? alertMail : sent).push({ to: body.to[0], subject: body.subject, text: body.text });
    return new Response("{}", { status: 200 });
  }
  return realFetch(input, init);
}) as typeof fetch;

const url = process.env.DATABASE_URL;
if (!url || /ep-curly-mode/.test(url) || /ep-curly-mode/.test(process.env.FIXTURE_DATABASE_URL ?? "")) throw new Error("Set DATABASE_URL to a Neon TEST branch.");

const { db } = await import("@/lib/db");
const flows = await import("@/lib/server/auth/flows");
const links = await import("@/lib/server/auth/links");
const staffAdmin = await import("@/lib/server/auth/staff-admin");
const { loadStaffAccess } = await import("@/lib/server/auth/access");

const pool = new pg.Pool({ connectionString: process.env.FIXTURE_DATABASE_URL ?? url, max: 3 });
const tag = `t${Date.now().toString(36)}`;
const ids = { superadmin: `${tag}-sa`, admin: `${tag}-ad`, member: `${tag}-me`, banned: `${tag}-bn` };
const emails = Object.fromEntries(Object.entries(ids).map(([k, v]) => [k, `${v}@signin-test.invalid`])) as Record<keyof typeof ids, string>;
const PASSWORD = "correct horse battery staple";

const request = (cookie = "", ip = "203.0.113.7") =>
  new Headers({ "x-forwarded-for": ip, "user-agent": "node-test", ...(cookie ? { cookie } : {}) });
const cookieJar = (setCookies: string[]) => setCookies.map((c) => c.split(";")[0]).join("; ");
const lastCode = (to: string) => {
  const mail = [...sent].reverse().find((m) => m.to === to);
  return /\b(\d{6})\b/.exec(mail?.text ?? "")?.[1] ?? "";
};
let ipCounter = 10;
const freshIp = () => `198.51.100.${ipCounter++}`;

async function makeUser(id: string, role: string, extra = "") {
  await pool.query(
    `INSERT INTO "user" ("id","name","email","email_verified","role","created_at","updated_at" ${extra ? ",banned" : ""})
     VALUES ($1,$2,$3,true,$4,now(),now() ${extra ? ",true" : ""})`,
    [id, id, `${id}@signin-test.invalid`, role],
  );
}

/** Invites by the superadmin and sets the password through the real link. */
async function onboard(email: string, role: "reviewer" | "admin") {
  const invite = await staffAdmin.inviteStaff({ actorPrompyUserId: ids.superadmin, email, role });
  const done = await links.completeLink({ token: invite.token, kind: "invite", password: PASSWORD });
  assert.ok(done);
  return { invite, adminUserId: done.adminUserId };
}

async function signIn(email: string, password = PASSWORD, ip = freshIp()) {
  // The one-code-a-minute cooldown is tested on its own below; clear it between steps.
  await pool.query(`DELETE FROM "admin_rate_limit" WHERE "key" LIKE 'code-cooldown:%' OR "key" LIKE 'code-send:%'`);
  const first = await flows.startSignIn({ email, password, headers: request("", ip) });
  if (!first.ok) return { first } as const;
  const jar = cookieJar(first.setCookies);
  return { first, jar, ip, code: lastCode(email) } as const;
}

before(async () => {
  await makeUser(ids.superadmin, "superadmin");
  await makeUser(ids.admin, "user");
  await makeUser(ids.member, "user");
  await makeUser(ids.banned, "user", "banned");
});

after(async () => {
  await pool.query(`DELETE FROM "admin_auth_event" WHERE "user_agent" = 'node-test'`).catch(() => {});
  await pool.query(`DELETE FROM "admin_rate_limit"`).catch(() => {});
  await pool.query(`DELETE FROM "admin_verification"`).catch(() => {});
  await pool.query(`DELETE FROM "user" WHERE "id" LIKE $1`, [`${tag}%`]);
  await pool.end();
  await db.$disconnect();
});

describe("staff management is superadmin only", () => {
  it("refuses an ordinary member, an admin and a banned account", async () => {
    await makeUser(`${tag}-x`, "admin");
    await assert.rejects(staffAdmin.inviteStaff({ actorPrompyUserId: ids.member, email: emails.admin, role: "admin" }), /prompy_admin_not_superadmin/);
    await assert.rejects(staffAdmin.inviteStaff({ actorPrompyUserId: `${tag}-x`, email: emails.admin, role: "admin" }), /prompy_admin_not_superadmin/);
    await assert.rejects(staffAdmin.inviteStaff({ actorPrompyUserId: ids.banned, email: emails.admin, role: "admin" }), /prompy_admin_not_superadmin/);
    const { rows } = await pool.query(`SELECT "role" FROM "user" WHERE "id" = $1`, [ids.admin]);
    assert.equal(rows[0].role, "user", "a refused invite changes no role");
  });
  it("cannot make anyone a superadmin", async () => {
    await assert.rejects(staffAdmin.inviteStaff({ actorPrompyUserId: ids.superadmin, email: emails.member, role: "superadmin" as never }), /prompy_admin_bad_role/);
  });
  it("refuses unknown accounts, unverified accounts and the superadmin themself", async () => {
    await assert.rejects(staffAdmin.inviteStaff({ actorPrompyUserId: ids.superadmin, email: "nobody@signin-test.invalid", role: "admin" }), /prompy_admin_user_not_found/);
    await assert.rejects(staffAdmin.inviteStaff({ actorPrompyUserId: ids.superadmin, email: emails.superadmin, role: "admin" }), /prompy_admin_superadmin_fixed/);
    await assert.rejects(staffAdmin.inviteStaff({ actorPrompyUserId: ids.superadmin, email: emails.banned, role: "admin" }), /not_eligible/);
  });
});

describe("invite, sign-in and email code", () => {
  let adminUserId = "";
  it("an invite sets the role, stores only a hash, and writes the audit entry", async () => {
    const { invite, adminUserId: id } = await onboard(emails.admin, "admin");
    adminUserId = id;
    const { rows } = await pool.query(`SELECT "token_hash" FROM "admin_invite" WHERE "admin_user_id" = $1`, [id]);
    assert.ok(rows.every((r) => r.token_hash !== invite.token && /^[0-9a-f]{64}$/.test(r.token_hash)));
    const role = await pool.query(`SELECT "role" FROM "user" WHERE "id" = $1`, [ids.admin]);
    assert.equal(role.rows[0].role, "admin");
    const audit = await pool.query(`SELECT 1 FROM "audit_log" WHERE "actor_id" = $1 AND "action" = 'staff.invite' AND "target_id" = $2`, [ids.superadmin, ids.admin]);
    assert.equal(audit.rowCount, 1);
  });

  it("an invite link works once", async () => {
    const again = await staffAdmin.inviteStaff({ actorPrompyUserId: ids.superadmin, email: emails.admin, role: "admin" });
    assert.ok(await links.peekLink(again.token, "invite"));
    assert.ok(await links.completeLink({ token: again.token, kind: "invite", password: PASSWORD }));
    assert.equal(await links.completeLink({ token: again.token, kind: "invite", password: PASSWORD }), null);
    assert.equal(await links.peekLink(again.token, "invite"), null);
  });

  it("stores the password as a hash, never the password", async () => {
    const { rows } = await pool.query(`SELECT "password" FROM "admin_account" WHERE "user_id" = $1`, [adminUserId]);
    assert.ok(rows[0].password && !rows[0].password.includes(PASSWORD));
  });

  it("the password alone never opens a session; the emailed code does", async () => {
    sent.length = 0;
    const step = await signIn(emails.admin);
    assert.ok(step.first.ok);
    const sessions = await pool.query(`SELECT count(*)::int AS n FROM "admin_session" WHERE "user_id" = $1`, [adminUserId]);
    assert.equal(sessions.rows[0].n, 0, "no session before the code");
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, emails.admin);
    assert.match(sent[0].subject, /sign-in code/);
    const code = lastCode(emails.admin);
    assert.match(code, /^\d{6}$/);

    const wrong = await flows.finishSignIn({ code: code === "000000" ? "111111" : "000000", headers: request(step.jar!, step.ip) });
    assert.equal(wrong.ok, false);

    const done = await flows.finishSignIn({ code, headers: request(step.jar!, step.ip) });
    assert.ok(done.ok, JSON.stringify(done));
    const after = await pool.query(`SELECT "step_up_at" FROM "admin_session" WHERE "user_id" = $1`, [adminUserId]);
    assert.equal(after.rowCount, 1);
    assert.ok(after.rows[0].step_up_at);
    assert.ok(done.ok && done.setCookies.some((c) => c.startsWith("padm.session_token=") && /HttpOnly/i.test(c) && /SameSite=Strict/i.test(c)));
    const access = await loadStaffAccess(adminUserId);
    assert.equal(access?.role, "admin");
  });

  it("a code works once", async () => {
    sent.length = 0;
    const step = await signIn(emails.admin);
    const code = lastCode(emails.admin);
    assert.ok((await flows.finishSignIn({ code, headers: request(step.jar!, step.ip) })).ok);
    const replay = await flows.finishSignIn({ code, headers: request(step.jar!, step.ip) });
    assert.equal(replay.ok, false);
  });

  it("five wrong codes kill the challenge, even the right code after that", async () => {
    sent.length = 0;
    const step = await signIn(emails.admin);
    const right = lastCode(emails.admin);
    const wrong = right === "999999" ? "888888" : "999999";
    let last;
    for (let i = 0; i < 6; i++) last = await flows.finishSignIn({ code: wrong, headers: request(step.jar!, step.ip) });
    assert.equal(last?.ok, false);
    const late = await flows.finishSignIn({ code: right, headers: request(step.jar!, step.ip) });
    assert.equal(late.ok, false, "the correct code no longer works once the attempts are used");
  });

  it("a stored code is hashed, not readable", async () => {
    sent.length = 0;
    await signIn(emails.admin);
    const code = lastCode(emails.admin);
    const { rows } = await pool.query(`SELECT "value" FROM "admin_verification" WHERE "identifier" LIKE '2fa-otp-%'`);
    assert.ok(rows.length > 0);
    assert.ok(rows.every((r) => !String(r.value).startsWith(`${code}:`)));
  });
});

describe("wrong passwords, lockout and no user enumeration", () => {
  it("answers the same for an unknown email, a member without a login, and a wrong password", async () => {
    const unknown = await signIn("ghost@signin-test.invalid", "whatever password 123");
    const member = await signIn(emails.member, PASSWORD);
    const wrong = await signIn(emails.admin, "wrong password 12345");
    for (const step of [unknown, member, wrong]) {
      assert.equal(step.first.ok, false);
      assert.equal(!step.first.ok && step.first.error, (unknown.first as { error: string }).error);
    }
  });

  it("locks the login after 5 wrong passwords, and then even the right password is refused", async () => {
    await makeUser(`${tag}-lk`, "user");
    const { adminUserId } = await onboard(`${tag}-lk@signin-test.invalid`, "reviewer");
    const email = `${tag}-lk@signin-test.invalid`;
    alertMail.length = 0;
    for (let i = 0; i < 5; i++) await signIn(email, "wrong password 12345");
    const row = await pool.query(`SELECT "failed_sign_ins", "locked_until" FROM "admin_user" WHERE "id" = $1`, [adminUserId]);
    assert.equal(row.rows[0].failed_sign_ins, 5);
    assert.ok(row.rows[0].locked_until && new Date(row.rows[0].locked_until).getTime() > Date.now());
    sent.length = 0;
    const locked = await signIn(email, PASSWORD);
    assert.equal(locked.first.ok, false);
    assert.equal(sent.length, 0, "no code is emailed to a locked login");
  });

  it("tells the other admins once when a login locks, and never the person locked out", async () => {
    await makeUser(`${tag}-lk2`, "user");
    const { adminUserId } = await onboard(`${tag}-lk2@signin-test.invalid`, "reviewer");
    const email = `${tag}-lk2@signin-test.invalid`;
    alertMail.length = 0;
    for (let i = 0; i < 5; i++) await signIn(email, "wrong password 12345");
    for (let waited = 0; alertMail.length === 0 && waited < 50; waited += 1) await new Promise((resolve) => setTimeout(resolve, 100));
    assert.ok(alertMail.length > 0, "the other admins were told");
    await new Promise((resolve) => setTimeout(resolve, 500)); // let every recipient's email finish
    const recipients = alertMail.map((m) => m.to);
    assert.equal(new Set(recipients).size, recipients.length, "one email per admin, not one per wrong attempt");
    assert.ok(!recipients.includes(email), "the locked person is not told by this");
    const roles = await pool.query(`SELECT a."email", u."role" FROM "admin_user" a JOIN "user" u ON u."id" = a."prompy_user_id" WHERE a."email" = ANY($1)`, [recipients]);
    assert.ok(roles.rows.every((r) => /admin/.test(String(r.role))), "only admins and the superadmin are told");
    assert.ok(alertMail.every((m) => !m.text.includes("12345") && !m.text.includes(PASSWORD) && !m.text.includes(email) && m.text.includes("/security")));
    // A sixth and seventh wrong attempt while locked write no new lock start, so no second alert.
    const before = alertMail.length;
    await signIn(email, "wrong password 12345"); await signIn(email, PASSWORD);
    await new Promise((resolve) => setTimeout(resolve, 500));
    assert.equal(alertMail.length, before, "no repeat alert while it stays locked");
    const locks = await pool.query(`SELECT count(*)::int AS n FROM "admin_auth_event" WHERE "admin_user_id" = $1 AND "event_type" = 'locked' AND "reason" = 'too_many_failures'`, [adminUserId]);
    assert.equal(locks.rows[0].n, 1);
  });

  it("rate-limits one address hammering the form", async () => {
    const ip = "192.0.2.77";
    const results = [];
    for (let i = 0; i < 25; i++) results.push(await flows.startSignIn({ email: `spray${i}@signin-test.invalid`, password: "x".repeat(14), headers: request("", ip) }));
    assert.ok(results.slice(20).every((r) => !r.ok && /Too many/.test(r.error)));
  });

  it("logs failures without storing the email address", async () => {
    const { rows } = await pool.query(`SELECT "identifier_hash", "reason" FROM "admin_auth_event" WHERE "reason" = 'unknown_login' LIMIT 5`);
    assert.ok(rows.length > 0);
    assert.ok(rows.every((r) => /^[0-9a-f]{64}$/.test(r.identifier_hash)));
  });
});

describe("the role is read from Prompy on every request", () => {
  it("demoting or banning ends the sessions and the access", async () => {
    await makeUser(`${tag}-dm`, "user");
    const email = `${tag}-dm@signin-test.invalid`;
    const { adminUserId } = await onboard(email, "reviewer");
    sent.length = 0;
    const step = await signIn(email);
    assert.ok((await flows.finishSignIn({ code: lastCode(email), headers: request(step.jar!, step.ip) })).ok);
    assert.equal((await pool.query(`SELECT 1 FROM "admin_session" WHERE "user_id" = $1`, [adminUserId])).rowCount, 1);

    await pool.query(`UPDATE "user" SET "role" = 'user' WHERE "id" = $1`, [`${tag}-dm`]);
    assert.equal((await pool.query(`SELECT 1 FROM "admin_session" WHERE "user_id" = $1`, [adminUserId])).rowCount, 0, "trigger ends sessions");
    assert.equal(await loadStaffAccess(adminUserId), null);
    const again = await signIn(email);
    assert.equal(again.first.ok, false, "a demoted login cannot start sign-in");
  });

  it("banning removes access at once", async () => {
    await makeUser(`${tag}-bb`, "user");
    const email = `${tag}-bb@signin-test.invalid`;
    const { adminUserId } = await onboard(email, "admin");
    assert.equal((await loadStaffAccess(adminUserId))?.role, "admin");
    await pool.query(`UPDATE "user" SET "banned" = true WHERE "id" = $1`, [`${tag}-bb`]);
    assert.equal(await loadStaffAccess(adminUserId), null);
  });

  it("changing the Prompy email breaks the login until it is invited again", async () => {
    await makeUser(`${tag}-em`, "user");
    const email = `${tag}-em@signin-test.invalid`;
    const { adminUserId } = await onboard(email, "reviewer");
    await pool.query(`UPDATE "user" SET "email" = $2 WHERE "id" = $1`, [`${tag}-em`, `${tag}-em2@signin-test.invalid`]);
    assert.equal(await loadStaffAccess(adminUserId), null);
  });
});

describe("password reset", () => {
  it("answers the same for unknown addresses and ends other sessions on use", async () => {
    await makeUser(`${tag}-rs`, "user");
    const email = `${tag}-rs@signin-test.invalid`;
    const { adminUserId } = await onboard(email, "admin");
    assert.equal(await links.issueResetLink("nobody@signin-test.invalid"), null);
    assert.equal(await links.issueResetLink(emails.member), null, "a member without a login gets no link");

    sent.length = 0;
    const step = await signIn(email);
    await flows.finishSignIn({ code: lastCode(email), headers: request(step.jar!, step.ip) });
    assert.equal((await pool.query(`SELECT 1 FROM "admin_session" WHERE "user_id" = $1`, [adminUserId])).rowCount, 1);

    const reset = await links.issueResetLink(email);
    assert.ok(reset);
    const next = "a brand new long passphrase";
    assert.ok(await links.completeLink({ token: reset.token, kind: "reset", password: next }));
    assert.equal(await links.completeLink({ token: reset.token, kind: "reset", password: next }), null);
    assert.equal((await pool.query(`SELECT 1 FROM "admin_session" WHERE "user_id" = $1`, [adminUserId])).rowCount, 0);
    assert.equal((await signIn(email, PASSWORD)).first.ok, false, "the old password no longer works");
    assert.ok((await signIn(email, next)).first.ok);
  });

  it("an invite token cannot be used as a reset token and the reverse", async () => {
    await makeUser(`${tag}-kx`, "user");
    const email = `${tag}-kx@signin-test.invalid`;
    const invite = await staffAdmin.inviteStaff({ actorPrompyUserId: ids.superadmin, email, role: "reviewer" });
    assert.equal(await links.completeLink({ token: invite.token, kind: "reset", password: PASSWORD }), null);
    assert.equal(await links.peekLink(invite.token, "reset"), null);
  });
});

describe("superadmin can change and remove staff, but never the superadmin", () => {
  it("changes a role, removes someone, and refuses to touch the superadmin", async () => {
    await makeUser(`${tag}-ch`, "user");
    const email = `${tag}-ch@signin-test.invalid`;
    await onboard(email, "reviewer");
    await staffAdmin.setStaffRole({ actorPrompyUserId: ids.superadmin, targetPrompyUserId: `${tag}-ch`, role: "admin" });
    assert.equal((await pool.query(`SELECT "role" FROM "user" WHERE "id" = $1`, [`${tag}-ch`])).rows[0].role, "admin");
    await assert.rejects(staffAdmin.setStaffRole({ actorPrompyUserId: `${tag}-ch`, targetPrompyUserId: `${tag}-ch`, role: "reviewer" }), /not_superadmin/);
    await assert.rejects(staffAdmin.removeStaff({ actorPrompyUserId: ids.superadmin, targetPrompyUserId: ids.superadmin }), /superadmin_fixed|staff_not_found/);

    await staffAdmin.removeStaff({ actorPrompyUserId: ids.superadmin, targetPrompyUserId: `${tag}-ch` });
    const gone = await pool.query(`SELECT u."role", a."disabled_at" FROM "user" u JOIN "admin_user" a ON a."prompy_user_id" = u."id" WHERE u."id" = $1`, [`${tag}-ch`]);
    assert.equal(gone.rows[0].role, "user");
    assert.ok(gone.rows[0].disabled_at);
    assert.equal((await signIn(email)).first.ok, false);
    const audit = await pool.query(`SELECT "action" FROM "audit_log" WHERE "actor_id" = $1 AND "target_id" = $2 ORDER BY "id"`, [ids.superadmin, `${tag}-ch`]);
    assert.deepEqual(audit.rows.map((r) => r.action), ["staff.invite", "staff.set_role", "staff.remove"]);
  });
});

describe("switch off, sign out everywhere, and send a new invite", () => {
  const prompyId = `${tag}-mg`;
  const email = `${prompyId}@signin-test.invalid`;
  let adminUserId = "";

  it("sets up a signed-in reviewer", async () => {
    await makeUser(prompyId, "user");
    adminUserId = (await onboard(email, "reviewer")).adminUserId;
    sent.length = 0;
    const step = await signIn(email);
    assert.ok((await flows.finishSignIn({ code: lastCode(email), headers: request(step.jar!, step.ip) })).ok);
    assert.equal((await pool.query(`SELECT 1 FROM "admin_session" WHERE "user_id" = $1`, [adminUserId])).rowCount, 1);
  });

  it("signs a person out everywhere and audits how many sessions ended", async () => {
    assert.equal(await staffAdmin.revokeStaffSessions({ actorPrompyUserId: ids.superadmin, targetPrompyUserId: prompyId }), 1);
    assert.equal((await pool.query(`SELECT 1 FROM "admin_session" WHERE "user_id" = $1`, [adminUserId])).rowCount, 0);
    const audit = await pool.query(`SELECT "data" FROM "audit_log" WHERE "actor_id" = $1 AND "action" = 'staff.revoke_sessions' AND "target_id" = $2`, [ids.superadmin, prompyId]);
    assert.equal(audit.rows[0].data.sessions, 1);
  });

  it("switches a login off (no sign-in, no invites) and back on, and audits both", async () => {
    await staffAdmin.setLoginDisabled({ actorPrompyUserId: ids.superadmin, targetPrompyUserId: prompyId, disabled: true });
    assert.equal(await loadStaffAccess(adminUserId), null);
    assert.equal((await signIn(email)).first.ok, false);
    await staffAdmin.setLoginDisabled({ actorPrompyUserId: ids.superadmin, targetPrompyUserId: prompyId, disabled: false });
    assert.equal((await loadStaffAccess(adminUserId))?.role, "reviewer", "the role was never touched");
    assert.ok((await signIn(email)).first.ok);
    const audit = await pool.query(`SELECT "action" FROM "audit_log" WHERE "actor_id" = $1 AND "target_id" = $2 AND "action" IN ('staff.disable', 'staff.enable') ORDER BY "id"`, [ids.superadmin, prompyId]);
    assert.deepEqual(audit.rows.map((row) => row.action), ["staff.disable", "staff.enable"]);
  });

  it("a new invite clears a lock and ends the old password's sessions, and the old invite link is dead", async () => {
    for (let i = 0; i < 5; i++) await signIn(email, "wrong password 12345");
    assert.ok((await pool.query(`SELECT "locked_until" FROM "admin_user" WHERE "id" = $1`, [adminUserId])).rows[0].locked_until);
    const invite = await staffAdmin.reissueInvite({ actorPrompyUserId: ids.superadmin, targetPrompyUserId: prompyId });
    assert.equal(invite.email, email);
    assert.equal((await pool.query(`SELECT "locked_until", "failed_sign_ins" FROM "admin_user" WHERE "id" = $1`, [adminUserId])).rows[0].locked_until, null);
    assert.ok(await links.peekLink(invite.token, "invite"));
    const second = await staffAdmin.reissueInvite({ actorPrompyUserId: ids.superadmin, targetPrompyUserId: prompyId });
    assert.equal(await links.peekLink(invite.token, "invite"), null, "an older link stops working");
    assert.ok(await links.completeLink({ token: second.token, kind: "invite", password: "a different long passphrase" }));
  });

  it("refuses everyone but the superadmin, the superadmin themself, the superadmin as a target, and non-staff", async () => {
    await makeUser(`${tag}-other`, "admin");
    // Since issue #57 an admin may sign a reviewer out, but still not another admin, so the target here is an admin login.
    await makeUser(`${tag}-ad2`, "user");
    await onboard(`${tag}-ad2@signin-test.invalid`, "admin");
    const attempts: [string, () => Promise<unknown>][] = [
      ["disable by an admin", () => staffAdmin.setLoginDisabled({ actorPrompyUserId: `${tag}-other`, targetPrompyUserId: prompyId, disabled: true })],
      ["revoke of an admin by another admin", () => staffAdmin.revokeStaffSessions({ actorPrompyUserId: `${tag}-other`, targetPrompyUserId: `${tag}-ad2` })],
      ["reissue by an admin", () => staffAdmin.reissueInvite({ actorPrompyUserId: `${tag}-other`, targetPrompyUserId: prompyId })],
      ["disable by a member", () => staffAdmin.setLoginDisabled({ actorPrompyUserId: ids.member, targetPrompyUserId: prompyId, disabled: true })],
    ];
    for (const [name, run] of attempts) await assert.rejects(run(), /not_superadmin/, name);
    const unchanged = await pool.query(`SELECT "disabled_at" FROM "admin_user" WHERE "id" = $1`, [adminUserId]);
    assert.equal(unchanged.rows[0].disabled_at, null, "refused calls changed nothing");

    await assert.rejects(staffAdmin.setLoginDisabled({ actorPrompyUserId: ids.superadmin, targetPrompyUserId: ids.superadmin, disabled: true }), /superadmin_fixed|staff_not_found/);
    await assert.rejects(staffAdmin.revokeStaffSessions({ actorPrompyUserId: ids.superadmin, targetPrompyUserId: ids.member }), /staff_not_found/);
    await assert.rejects(staffAdmin.reissueInvite({ actorPrompyUserId: ids.superadmin, targetPrompyUserId: "nobody" }), /staff_not_found/);
  });
});

describe("superadmin bootstrap (owner script)", () => {
  it("creates the superadmin login and prints a working single-use link, and refuses a non-superadmin", async () => {
    const owner = process.env.FIXTURE_DATABASE_URL ?? url;
    const run = (email: string) =>
      promisify(execFile)("node", ["scripts/bootstrap-superadmin.mjs", email], {
        env: { ...process.env, BOOTSTRAP_DATABASE_URL: owner, ADMIN_URL: "http://localhost:3100", NODE_NO_WARNINGS: "1" },
      });
    const { stdout } = await run(emails.superadmin);
    const token = /\/invite\/([A-Za-z0-9_-]{43})/.exec(stdout)?.[1];
    assert.ok(token, "prints an invite link");
    const row = await pool.query(`SELECT "token_hash" FROM "admin_invite" WHERE "kind" = 'invite' AND "used_at" IS NULL`);
    assert.ok(row.rows.every((r) => r.token_hash !== token), "only the hash is stored");
    assert.ok(await links.peekLink(token, "invite"));
    assert.ok(await links.completeLink({ token, kind: "invite", password: PASSWORD }));
    sent.length = 0;
    const step = await signIn(emails.superadmin);
    assert.ok(step.first.ok);
    const done = await flows.finishSignIn({ code: lastCode(emails.superadmin), headers: request(step.jar!, step.ip) });
    assert.ok(done.ok);
    assert.equal((await loadStaffAccess((await pool.query(`SELECT "id" FROM "admin_user" WHERE "prompy_user_id" = $1`, [ids.superadmin])).rows[0].id))?.role, "superadmin");
    await assert.rejects(run(emails.member), /not a superadmin/);
  });
});

describe("asking for another code", () => {
  it("works for a live challenge, respects the cooldown, and refuses without one", async () => {
    await makeUser(`${tag}-rc`, "user");
    const email = `${tag}-rc@signin-test.invalid`;
    await onboard(email, "reviewer");
    sent.length = 0;
    const step = await signIn(email);
    assert.ok(step.first.ok);
    const tooSoon = await flows.resendSignInCode({ headers: request(step.jar!, step.ip) });
    assert.equal(tooSoon.ok, false, "one code a minute");
    await pool.query(`DELETE FROM "admin_rate_limit" WHERE "key" LIKE 'code-cooldown:%'`);
    const again = await flows.resendSignInCode({ headers: request(step.jar!, step.ip) });
    assert.ok(again.ok);
    assert.equal(sent.filter((mail) => mail.to === email).length, 2);
    const newest = lastCode(email);
    assert.ok((await flows.finishSignIn({ code: newest, headers: request(step.jar!, step.ip) })).ok);
    const none = await flows.resendSignInCode({ headers: request("", step.ip) });
    assert.equal(none.ok, false);
    assert.ok(!none.ok && none.restart);
  });
});

describe("code cooldown", () => {
  it("allows one email a minute per login", async () => {
    await makeUser(`${tag}-cd`, "user");
    const email = `${tag}-cd@signin-test.invalid`;
    await onboard(email, "reviewer");
    await pool.query(`DELETE FROM "admin_rate_limit" WHERE "key" LIKE 'code-%'`);
    sent.length = 0;
    const first = await flows.startSignIn({ email, password: PASSWORD, headers: request("", freshIp()) });
    assert.ok(first.ok);
    const second = await flows.startSignIn({ email, password: PASSWORD, headers: request("", freshIp()) });
    assert.equal(second.ok, false);
    assert.equal(sent.length, 1);
  });
});

describe("database rules", () => {
  it("deleting a Prompy account does not break the sign-in record", async () => {
    await makeUser(`${tag}-dl`, "user");
    const email = `${tag}-dl@signin-test.invalid`;
    const { adminUserId } = await onboard(email, "reviewer");
    await signIn(email, "wrong password 12345");
    assert.ok((await pool.query(`SELECT 1 FROM "admin_auth_event" WHERE "admin_user_id" = $1`, [adminUserId])).rowCount);
    await pool.query(`DELETE FROM "user" WHERE "id" = $1`, [`${tag}-dl`]);
    assert.equal((await pool.query(`SELECT 1 FROM "admin_user" WHERE "id" = $1`, [adminUserId])).rowCount, 0);
    assert.equal((await pool.query(`SELECT 1 FROM "admin_auth_event" WHERE "admin_user_id" IS NULL AND "reason" = 'wrong_password'`)).rowCount! > 0, true);
  });
  it("refuses a login with two-factor off, and keeps the sign-in record append-only", async () => {
    await assert.rejects(pool.query(`UPDATE "admin_user" SET "two_factor_enabled" = false`), /two_factor_required/);
    await assert.rejects(pool.query(`UPDATE "admin_auth_event" SET "reason" = 'x'`), /append-only/);
    await assert.rejects(pool.query(`DELETE FROM "admin_auth_event"`), /append-only/);
  });
});
