/**
 * Security signals, staff sessions, the revoke hierarchy and the lockout alert through the same
 * server code the pages call, against a Neon TEST branch (never production), with every signal
 * computed from real rows. Run: DATABASE_URL=<test branch> npm run test:db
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
const security = await import("@/lib/server/security");
const { revokeStaffSessions } = await import("@/lib/server/auth/staff-admin");
const alerts = await import("@/lib/server/auth/alerts");
const rules = await import("@/lib/security/rules");

const pool = new pg.Pool({ connectionString: process.env.FIXTURE_DATABASE_URL ?? url, max: 3 });
const tag = `sc${Date.now().toString(36)}`;
const handle = (id: string) => `h${tag}${id.slice(-4)}`.replace(/[^a-z0-9]/gi, "").toLowerCase().slice(0, 20);
const S = { su: `${tag}-su`, a1: `${tag}-a1`, a2: `${tag}-a2`, r1: `${tag}-r1`, r2: `${tag}-r2`, banned: `${tag}-bn`, plain: `${tag}-pl` };
const roleOf: Record<string, string> = { [S.su]: "superadmin", [S.a1]: "admin", [S.a2]: "admin", [S.r1]: "reviewer", [S.r2]: "reviewer", [S.banned]: "admin" };
const AU = (id: string) => `${id}-au`;
const members: string[] = [];
const dayAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
const ip = (name: string) => `ip-${tag}-${name}`;

async function user(id: string, role: string, createdAgo = "0 days", method = true) {
  await pool.query(`INSERT INTO "user" ("id", "name", "email", "email_verified", "role", "banned", "created_at", "updated_at") VALUES ($1, $1, $2, true, $3, $4, now() - ($5)::interval, now())`,
    [id, `${id}@security-test.invalid`, role, id === S.banned, createdAgo]);
  await pool.query(`INSERT INTO "profile" ("user_id", "handle", "display_name", "updated_at") VALUES ($1, $2, $1, now())`, [id, handle(id)]);
  if (method) await pool.query(`INSERT INTO "account" ("id", "account_id", "provider_id", "user_id", "created_at", "updated_at") VALUES ($1, $1, 'google', $2, now(), now())`, [`${id}-acc`, id]);
  members.push(id);
}
async function staffLogin(id: string) {
  await pool.query(`INSERT INTO "admin_user" ("id", "name", "email", "prompy_user_id", "two_factor_enabled", "updated_at") VALUES ($1, $2, $3, $4, true, now())`, [AU(id), `Staff ${id.slice(-3)}`, `${id}@security-test.invalid`, id]);
}
async function staffSession(id: string, n: number, over: { ago?: string; expires?: string; address?: string } = {}) {
  await pool.query(
    `INSERT INTO "admin_session" ("id", "expires_at", "token", "user_id", "ip_address", "user_agent", "created_at", "last_seen_at", "updated_at") VALUES ($1, now() + ($2)::interval, $3, $4, $5, $6, now() - ($7)::interval, now() - ($7)::interval, now())`,
    [`${id}-s${n}`, over.expires ?? "1 hour", `${id}-tok${n}`, AU(id), over.address ?? ip("office"), `ua-${tag}`, over.ago ?? "5 minutes"]);
}
const event = (id: string | null, type: string, ago: string, address: string | null, reason: string | null = null) =>
  pool.query(`INSERT INTO "admin_auth_event" ("id", "occurred_at", "event_type", "admin_user_id", "ip_address", "user_agent", "reason") VALUES (uuidv7(), now() - ($1)::interval, $2, $3, $4, $5, $6) RETURNING "id", "occurred_at"`,
    [ago, type, id ? AU(id) : null, address, `ua-${tag}`, reason]);
async function memberSession(userId: string, n: string, over: { ago?: string; address?: string; expires?: string; impersonated?: string } = {}) {
  await pool.query(`INSERT INTO "session" ("id", "expires_at", "token", "created_at", "updated_at", "ip_address", "user_agent", "user_id", "impersonated_by") VALUES ($1, now() + ($2)::interval, $3, now() - ($4)::interval, now(), $5, $6, $7, $8)`,
    [`${tag}-ms-${n}`, over.expires ?? "1 day", `${tag}-mt-${n}`, over.ago ?? "1 hour", over.address ?? null, `ua-${tag}`, userId, over.impersonated ?? null]);
}
const audit = (actor: string, action: string, type: string, target: string, ago = "1 hour") =>
  pool.query(`INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data", "created_at") VALUES ($1, $2, $3, $4, '{"secret":"never shown"}'::jsonb, now() - ($5)::interval)`, [actor, action, type, target, ago]);
const refusal = (promise: Promise<unknown>) => promise.then(() => "", (error: unknown) => String((error as Error).message));
const sessionCount = async (id: string) => (await pool.query(`SELECT count(*)::int AS n FROM "admin_session" WHERE "user_id" = $1`, [AU(id)])).rows[0].n as number;

let baseline: Record<string, number> = {};
let baselineBursts = 0;

before(async () => {
  for (const id of Object.keys(roleOf).map((k) => k)) await user(id, roleOf[id], "0 days", false);
  await user(S.plain, "user", "0 days", false);
  for (const id of [S.su, S.a1, S.a2, S.r1, S.r2, S.banned]) await staffLogin(id);
  baseline = (await security.signInCounts(new Date())).byType;
  baselineBursts = (await security.signups(new Date())).filter((d) => d.burst).length;

  await staffSession(S.su, 1); await staffSession(S.a1, 1); await staffSession(S.a1, 2, { ago: "2 hours", address: ip("home") });
  await staffSession(S.a2, 1); await staffSession(S.r1, 1); await staffSession(S.r2, 1);
  await staffSession(S.r1, 2, { expires: "-1 hour", ago: "3 days" }); // expired: not listed
  await staffSession(S.banned, 1);

  // A1: a lock that began, six wrong passwords, and a sign-in from a new address after sign-ins from a known one.
  await event(S.a1, "locked", "2 hours", ip("home"), "too_many_failures");
  for (let i = 0; i < 6; i += 1) await event(S.a1, "password_failed", `${i + 3} hours`, ip("home"), "wrong_password");
  await event(S.a1, "sign_in", "20 days", ip("office")); await event(S.a1, "sign_in", "1 day", ip("cafe"));
  // A2: four failures (not enough), signs in from the same address as before.
  for (let i = 0; i < 4; i += 1) await event(S.a2, "password_failed", `${i + 1} hours`, ip("office"), "wrong_password");
  await event(S.a2, "sign_in", "15 days", ip("office")); await event(S.a2, "sign_in", "1 day", ip("office"));
  // R1: a brand new login with no earlier sign-in: its address is not "new".
  await event(S.r1, "sign_in", "1 day", ip("fresh"));
  // Too old for the 7-day window and the 31-day summary.
  await event(S.a2, "password_failed", "45 days", ip("office"), "wrong_password");

  await audit(S.a1, "user.ban", "user", S.plain, "2 hours");
  await audit(S.su, "staff.set_role", "user", S.a2, "3 hours");
  await audit(S.a1, "entitlement.revoke", "entitlement", `${tag}-ent`, "4 hours");
  await audit(S.a1, "review.approve", "prompt_revision", `${tag}-rev`, "1 hour"); // not a security change
  await audit(S.a1, "user.ban", "user", S.plain, "100 days"); // older than 90 days
});

after(async () => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`SELECT set_config('prompy.admin_purge', 'on', true)`);
    await client.query(`DELETE FROM "admin_auth_event" WHERE "user_agent" = $1`, [`ua-${tag}`]);
    await client.query("COMMIT");
  } catch {
    await client.query("ROLLBACK").catch(() => {});
  } finally {
    client.release();
  }
  await pool.query(`DELETE FROM "audit_log" WHERE "data" ->> 'secret' = 'never shown' AND "actor_id" LIKE $1`, [`${tag}%`]).catch(() => {});
  await pool.query(`DELETE FROM "audit_log" WHERE "actor_id" LIKE $1`, [`${tag}%`]).catch(() => {});
  await pool.query(`DELETE FROM "user" WHERE "id" LIKE $1`, [`${tag}%`]).catch(() => {});
  await pool.end();
  await db.$disconnect();
});

describe("staff sessions", () => {
  it("lists only open sessions with the person, role, address and browser, and never the token", async () => {
    const mine = (await security.staffSessions()).filter((s) => s.adminUserId.startsWith(tag));
    assert.deepEqual(mine.map((s) => `${s.prompyUserId.slice(tag.length + 1)}:${s.role}`).sort(), ["a1:admin", "a1:admin", "a2:admin", "bn:admin", "r1:reviewer", "r2:reviewer", "su:superadmin"]);
    assert.ok(mine.every((s) => s.expiresAt > new Date() && s.userAgent === `ua-${tag}`));
    assert.ok(!JSON.stringify(mine).includes("tok"), "no session token is read");
    assert.deepEqual(Object.keys(mine[0]).sort(), ["adminUserId", "createdAt", "expiresAt", "ip", "lastSeenAt", "name", "prompyUserId", "role", "sessionId", "userAgent"]);
  });
});

describe("staff sign-in", () => {
  it("counts the last 7 days by type", async () => {
    const counts = await security.signInCounts(new Date());
    assert.equal((counts.byType.password_failed ?? 0) - (baseline.password_failed ?? 0), 10, "6 + 4 recent wrong passwords; the 45-day-old one is outside");
    assert.equal((counts.byType.locked ?? 0) - (baseline.locked ?? 0), 1);
    assert.equal((counts.byType.sign_in ?? 0) - (baseline.sign_in ?? 0), 3, "A1, A2 and R1 each signed in 1 day ago; the 20 and 15-day-old ones are outside the 7");
    assert.equal(counts.days.length, rules.SIGN_IN_DAYS);
    assert.equal(counts.days.at(-1), dayAgo(0));
  });
  it("flags a lock, five or more failures, and a new address, and nothing else", async () => {
    const mine = (await security.signInAttention(S.a1)).filter((a) => a.adminUserId.startsWith(tag));
    const by = (person: string) => mine.filter((a) => a.adminUserId === AU(person)).map((a) => a.reason).sort();
    assert.deepEqual(by(S.a1), ["locked", "many_failures", "new_ip"]);
    assert.deepEqual(by(S.a2), [], "four failures and a known address are not flagged");
    assert.deepEqual(by(S.r1), [], "a login with no earlier sign-in has no 'new' address");
    const newIp = mine.find((a) => a.reason === "new_ip");
    assert.equal(newIp?.ip, ip("cafe"));
    assert.equal(mine.find((a) => a.reason === "many_failures")?.events, 6);
  });
  it("is answered only for an admin", async () => {
    assert.match(await refusal(security.signInAttention(S.r1)), /prompy_admin_not_admin/);
    assert.match(await refusal(security.signInAttention(S.plain)), /prompy_admin_not_admin/);
    assert.match(await refusal(security.signInAttention(S.banned)), /prompy_admin_not_admin/);
  });
});

describe("recent account and staff changes", () => {
  it("lists bans, role changes and revokes with names, newest first, and nothing else", async () => {
    const mine = (await security.recentChanges(5000)).filter((c) => c.actorName?.startsWith(`h${tag}`));
    assert.deepEqual(mine.map((c) => c.action), ["user.ban", "staff.set_role", "entitlement.revoke"]);
    assert.equal(mine[0].targetName, handle(S.plain));
    assert.ok(!JSON.stringify(mine).includes("never shown"), "the entry's data is never read");
    assert.ok(mine.every((c, i, all) => i === 0 || all[i - 1].at >= c.at));
  });
});

describe("member signals", () => {
  it("flags a sign-up burst, leaves out sample accounts, and keeps a quiet day unflagged", async () => {
    for (let i = 0; i < 12; i += 1) await user(`${tag}-bu${i}`, "user", "3 days");
    for (let i = 0; i < 9; i += 1) await user(`${tag}-qu${i}`, "user", "20 days");
    for (let i = 0; i < 12; i += 1) await user(`${tag}-sm${i}`, "user", "24 days", false); // no sign-in method: a sample, not counted
    const days = await security.signups(new Date());
    assert.equal(days.length, rules.SIGNUP_DAYS);
    const burst = days.find((d) => d.day === dayAgo(3));
    assert.ok(burst && burst.count >= 12);
    assert.equal(burst.burst, burst.count >= rules.BURST_MIN && burst.count >= rules.BURST_FACTOR * Math.max(1, burst.usual));
    assert.equal(burst.burst, true, "twelve sign-ups on a quiet day is a burst");
    const quiet = days.find((d) => d.day === dayAgo(20));
    assert.ok(quiet && quiet.count >= 9 && quiet.burst === false, "nine is under the minimum");
    const sample = days.find((d) => d.day === dayAgo(24));
    assert.ok(!sample || sample.count < 12, "sample accounts are not counted");
    assert.equal(days.filter((d) => d.burst).length, baselineBursts + 1);
  });
  it("flags five accounts from one address in a day, and not four, a long spread, or impersonated sessions", async () => {
    for (let i = 0; i < 5; i += 1) { await user(`${tag}-ip5-${i}`, "user", "0 days", false); await memberSession(`${tag}-ip5-${i}`, `5-${i}`, { address: ip("five"), ago: `${i} hours` }); }
    for (let i = 0; i < 4; i += 1) { await user(`${tag}-ip4-${i}`, "user", "0 days", false); await memberSession(`${tag}-ip4-${i}`, `4-${i}`, { address: ip("four"), ago: `${i} hours` }); }
    for (let i = 0; i < 5; i += 1) { await user(`${tag}-ips-${i}`, "user", "0 days", false); await memberSession(`${tag}-ips-${i}`, `s-${i}`, { address: ip("spread"), ago: `${i * 40} hours` }); }
    for (let i = 0; i < 5; i += 1) { await user(`${tag}-ipi-${i}`, "user", "0 days", false); await memberSession(`${tag}-ipi-${i}`, `i-${i}`, { address: ip("imp"), ago: `${i} hours`, impersonated: i === 4 ? S.su : undefined }); }
    // Six accounts on one address, the oldest session just outside the seven days the page looks at: the count and the names must agree.
    for (const [i, hours] of [169, 167, 166.9, 166.8, 166.7, 166.6].entries()) {
      await user(`${tag}-ipe-${i}`, "user", "0 days", false);
      await memberSession(`${tag}-ipe-${i}`, `e-${i}`, { address: ip("edge"), ago: `${hours} hours` });
    }
    const found = (await security.ipClusters()).filter((c) => c.ip.startsWith(`ip-${tag}-`));
    const edge = found.find((c) => c.ip === ip("edge"));
    assert.ok(edge && edge.accounts === 5 && edge.handles.length === 5, "five accounts counted, the same five named");
    assert.ok(!edge.handles.some((h) => h.includes("ipe-0") || h === handle(`${tag}-ipe-0`)), "the session older than seven days is not listed");
    assert.deepEqual(found.filter((c) => c.ip !== ip("edge")).map((c) => c.ip), [ip("five")]);
    assert.equal(found[0].accounts, 5);
    assert.equal(found[0].handles.length, 5);
    assert.ok(found[0].handles.every((h) => h.startsWith(`h${tag}`)));
  });
  it("flags an account with ten active sessions, not nine, and not expired ones", async () => {
    await user(`${tag}-ms10`, "user", "0 days", false); await user(`${tag}-ms9`, "user", "0 days", false);
    for (let i = 0; i < 10; i += 1) await memberSession(`${tag}-ms10`, `m10-${i}`);
    for (let i = 0; i < 9; i += 1) await memberSession(`${tag}-ms9`, `m9-${i}`);
    await memberSession(`${tag}-ms9`, "m9-old", { expires: "-1 hour", ago: "2 days" }); // expired: does not count
    const found = (await security.manySessions()).filter((m) => m.userId.startsWith(tag));
    assert.deepEqual(found.map((m) => [m.userId.slice(tag.length + 1), m.sessions]), [["ms10", 10]]);
  });
  it("counts the flags the overview tile shows", async () => {
    // A burst ten days ago is outside the last week but on the Security page, so the tile counts it.
    for (let i = 0; i < 12; i += 1) await user(`${tag}-ob${i}`, "user", "10 days");
    const now = new Date();
    const [attention, days, clusters, many] = await Promise.all([security.signInAttention(S.a1), security.signups(now), security.ipClusters(now), security.manySessions()]);
    // Every burst day the Security page lists counts, not only the last week's.
    const expected = attention.length + days.filter((d) => d.burst).length + clusters.length + many.length;
    assert.equal(days.find((d) => d.day === dayAgo(10))?.burst, true, "the older burst is flagged");
    assert.equal(await security.flagCount(S.a1, now), expected);
    assert.ok(expected >= 3 + 1 + 2 + 1, "this run's A1 flags, the five-account address and the ten-session account");
  });
});

describe("who may sign whom out", () => {
  const revoke = (actor: string, target: string) => revokeStaffSessions({ actorPrompyUserId: actor, targetPrompyUserId: target });
  it("lets an admin sign a reviewer out, writes the audit entry, and leaves other people's sessions", async () => {
    assert.equal(await sessionCount(S.r1), 2);
    assert.equal(await revoke(S.a1, S.r1), 2);
    assert.equal(await sessionCount(S.r1), 0);
    assert.equal(await sessionCount(S.r2), 1, "another reviewer is untouched");
    const row = (await pool.query(`SELECT "actor_id", "target_id", "data" FROM "audit_log" WHERE "action" = 'staff.revoke_sessions' AND "target_id" = $1`, [S.r1])).rows[0];
    assert.deepEqual({ actor: row.actor_id, sessions: row.data.sessions, role: row.data.targetRole }, { actor: S.a1, sessions: 2, role: "reviewer" });
  });
  it("refuses an admin acting on another admin, the superadmin, or themself", async () => {
    assert.match(await refusal(revoke(S.a1, S.a2)), /prompy_admin_not_superadmin/);
    assert.match(await refusal(revoke(S.a1, S.su)), /prompy_admin_superadmin_fixed/);
    assert.match(await refusal(revoke(S.a1, S.a1)), /prompy_admin_superadmin_fixed/);
    assert.equal(await sessionCount(S.a2), 1);
    assert.equal(await sessionCount(S.a1), 2);
    assert.equal(await sessionCount(S.su), 1);
  });
  it("lets the superadmin sign an admin out, but not the superadmin or themself", async () => {
    assert.equal(await revoke(S.su, S.a2), 1);
    assert.equal(await sessionCount(S.a2), 0);
    assert.match(await refusal(revoke(S.su, S.su)), /prompy_admin_superadmin_fixed/);
    assert.equal(await sessionCount(S.su), 1);
  });
  it("refuses a login whose person is no longer a reviewer or an admin, and signs nobody out", async () => {
    await user(`${tag}-gone`, "user", "0 days", false);
    await staffLogin(`${tag}-gone`); await staffSession(`${tag}-gone`, 1);
    assert.match(await refusal(revoke(S.a1, `${tag}-gone`)), /prompy_admin_staff_not_found/);
    assert.match(await refusal(revoke(S.su, `${tag}-gone`)), /prompy_admin_staff_not_found/);
    assert.equal(await sessionCount(`${tag}-gone`), 1);
    const audits = await pool.query(`SELECT 1 FROM "audit_log" WHERE "action" = 'staff.revoke_sessions' AND "target_id" = $1`, [`${tag}-gone`]);
    assert.equal(audits.rowCount, 0, "no audit entry for a refused revoke");
  });
  it("refuses a reviewer, a member, a banned admin, and an unknown or non-staff target", async () => {
    assert.match(await refusal(revoke(S.r2, S.a1)), /prompy_admin_not_admin/);
    assert.match(await refusal(revoke(S.plain, S.r2)), /prompy_admin_not_admin/);
    assert.match(await refusal(revoke(S.banned, S.r2)), /prompy_admin_not_admin/);
    assert.match(await refusal(revoke(S.a1, S.plain)), /prompy_admin_staff_not_found/);
    assert.match(await refusal(revoke(S.a1, `${tag}-nobody`)), /prompy_admin_staff_not_found/);
    assert.equal(await sessionCount(S.r2), 1);
  });
  it("the page's rule matches the database's", () => {
    const matrix: [string, string, boolean][] = [["admin", "reviewer", true], ["admin", "admin", false], ["admin", "superadmin", false], ["superadmin", "reviewer", true], ["superadmin", "admin", true], ["superadmin", "superadmin", false], ["reviewer", "reviewer", false]];
    for (const [actor, target, allowed] of matrix) assert.equal(rules.canRevokeStaffSessions(actor as never, { role: target, isSelf: false }), allowed, `${actor} -> ${target}`);
    assert.equal(rules.canRevokeStaffSessions("superadmin", { role: "reviewer", isSelf: true }), false);
  });
});

describe("the lockout alert", () => {
  const realFetch = globalThis.fetch;
  const sent: { to: string; subject: string; text: string }[] = [];
  const stub = () => {
    sent.length = 0;
    globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      sent.push({ to: body.to[0], subject: body.subject, text: body.text });
      return new Response("{}", { status: 200 });
    }) as typeof fetch;
  };
  const unconfigure = () => { delete process.env.RESEND_API_KEY; delete process.env.ADMIN_EMAIL_FROM; };
  after(() => { globalThis.fetch = realFetch; unconfigure(); });

  const lock = async (who: string, ago = "0 seconds") => (await event(who, "locked", ago, ip("home"), "too_many_failures")).rows[0].id as string;
  const on = () => { process.env.RESEND_API_KEY = "re_test_key"; process.env.ADMIN_EMAIL_FROM = "alerts@example.invalid"; stub(); };

  it("says it is off, and sends nothing, when no email provider is configured", async () => {
    unconfigure(); stub();
    assert.equal(alerts.lockoutAlertsConfigured(), false);
    assert.deepEqual(await alerts.alertAdminsOfLockout(AU(S.a1), await lock(S.a1, "5 hours")), { decision: "not_configured", sent: 0 });
    assert.equal(sent.length, 0);
  });
  it("emails the other active admins once, never the locked person, a reviewer, a banned admin or a switched-off login, and carries no address", async () => {
    on();
    assert.equal(alerts.lockoutAlertsConfigured(), true);
    // The banned admin is banned in Prompy only: their login is not switched off, so only the access rules keep them out.
    await pool.query(`UPDATE "user" SET "banned" = true, "ban_expires" = NULL WHERE "id" = $1`, [S.banned]);
    const result = await alerts.alertAdminsOfLockout(AU(S.a1), await lock(S.a1));
    assert.equal(result.decision, "send");
    const to = sent.map((m) => m.to);
    assert.ok(to.includes(`${S.su}@security-test.invalid`) && to.includes(`${S.a2}@security-test.invalid`));
    assert.ok(!to.includes(`${S.a1}@security-test.invalid`), "not the person locked out");
    assert.ok(!to.some((address) => address.startsWith(S.r1) || address.startsWith(S.r2)), "not a reviewer");
    assert.ok(!to.includes(`${S.banned}@security-test.invalid`), "not a banned admin");
    assert.equal(result.sent, sent.length);
    assert.ok(sent.every((m) => !m.text.includes("ip-") && !m.text.includes("@security-test") && m.text.includes("/security")));
  });
  it("does not email a login that is switched off", async () => {
    on();
    await pool.query(`UPDATE "admin_user" SET "disabled_at" = now() WHERE "id" = $1`, [AU(S.a2)]);
    await alerts.alertAdminsOfLockout(AU(S.r2), await lock(S.r2));
    assert.ok(!sent.some((m) => m.to === `${S.a2}@security-test.invalid`));
    assert.ok(sent.some((m) => m.to === `${S.su}@security-test.invalid`));
    await pool.query(`UPDATE "admin_user" SET "disabled_at" = NULL WHERE "id" = $1`, [AU(S.a2)]);
  });
  it("stays quiet for a second lock of the same person within the hour, and speaks for another person", async () => {
    on();
    await lock(S.r1, "3 minutes"); // the first lock of the hour (its alert went out then)
    assert.deepEqual(await alerts.alertAdminsOfLockout(AU(S.r1), await lock(S.r1, "1 minute")), { decision: "already_alerted", sent: 0 });
    assert.equal(sent.length, 0);
    assert.equal((await alerts.alertAdminsOfLockout(AU(S.su), await lock(S.su, "1 minute"))).decision, "send");
  });
  it("sends again once the hour has passed", async () => {
    on();
    await lock(S.a2, "3 hours");
    assert.equal((await alerts.alertAdminsOfLockout(AU(S.a2), await lock(S.a2))).decision, "send");
  });
  it("two locks that commit together send exactly one email, not none and not two", async () => {
    on();
    const first = await lock(S.banned, "2 hours");
    const same = (await pool.query(`INSERT INTO "admin_auth_event" ("id", "occurred_at", "event_type", "admin_user_id", "ip_address", "user_agent", "reason") SELECT uuidv7(), "occurred_at", "event_type", "admin_user_id", "ip_address", "user_agent", "reason" FROM "admin_auth_event" WHERE "id" = $1 RETURNING "id"`, [first])).rows[0].id as string;
    const [a, b] = await Promise.all([alerts.alertAdminsOfLockout(AU(S.banned), first), alerts.alertAdminsOfLockout(AU(S.banned), same)]);
    assert.deepEqual([a.decision, b.decision].sort(), ["already_alerted", "send"]);
  });
  it("sends nothing when this lock's own event was not recorded, so a failed write cannot cause a repeat", async () => {
    on();
    await lock(S.a1, "10 minutes"); // an alert already went out for this person
    assert.deepEqual(await alerts.alertAdminsOfLockout(AU(S.a1), "00000000-0000-7000-8000-000000000000"), { decision: "not_recorded", sent: 0 });
    assert.equal(sent.length, 0);
  });
});
