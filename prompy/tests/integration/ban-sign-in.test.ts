// Needs a migrated database (a Neon TEST branch, never production). Creates
// throwaway members and removes everything it made when it finishes.
//
// Checks how a ban looks to the member through the app's own sign-in:
// a banned member cannot sign in (they get the fixed message, not the staff
// reason), an expired ban lifts by itself, and the admin site's ban function
// ends the sessions the member already has.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ quiet: true });

const { db } = await import("@/lib/db");
const { auth } = await import("@/lib/auth/server");

const run = randomBytes(4).toString("hex");
const PASSWORD = `Test-${randomBytes(8).toString("hex")}`;
const ids = { member: `zz-ban-member-${run}`, expired: `zz-ban-expired-${run}`, staff: `zz-ban-staff-${run}` };
const email = (id: string) => `${id}@ban-test.invalid`;

before(async () => {
  const context = await auth.$context;
  const hash = await context.password.hash(PASSWORD);
  for (const id of [ids.member, ids.expired, ids.staff]) {
    await db.user.create({ data: { id, name: id, email: email(id), emailVerified: true, role: id === ids.staff ? "admin" : "user" } });
    await db.account.create({ data: { id: `${id}-acc`, accountId: id, providerId: "credential", userId: id, password: hash } });
  }
});

after(async () => {
  await db.user.deleteMany({ where: { id: { in: Object.values(ids) } } });
  await db.$disconnect();
});

const signIn = (id: string) => auth.api.signInEmail({ body: { email: email(id), password: PASSWORD } });
const failure = (promise: Promise<unknown>) =>
  promise.then(() => null, (error: { status?: string | number; body?: { message?: string; code?: string } }) => error);

describe("a banned member", () => {
  it("can sign in before the ban", async () => {
    const result = await signIn(ids.member);
    assert.ok(result.token);
    assert.equal(await db.session.count({ where: { userId: ids.member } }), 1);
  });

  it("is signed out by the ban function and cannot sign in again", async () => {
    // The admin site's function, run as the owner here (its own tests cover who may call it).
    await db.user.update({ where: { id: ids.staff }, data: { role: "admin" } });
    await db.$queryRaw`SELECT "prompy_admin_ban_user"(${ids.staff}, ${ids.member}, 'test reason that staff wrote', NULL)`;
    assert.equal(await db.session.count({ where: { userId: ids.member } }), 0, "existing sessions ended at once");
    const error = await failure(signIn(ids.member));
    assert.ok(error, "sign-in is refused");
    const message = JSON.stringify(error.body ?? error);
    assert.match(message, /suspended/i, "the member sees the fixed message");
    assert.ok(!message.includes("test reason that staff wrote"), "never the staff's reason");
    assert.equal(await db.session.count({ where: { userId: ids.member } }), 0);
  });

  it("can sign in again after an unban", async () => {
    await db.$executeRaw`SELECT "prompy_admin_unban_user"(${ids.staff}, ${ids.member}, NULL)`;
    assert.ok((await signIn(ids.member)).token);
  });
});

describe("a ban that has expired", () => {
  it("lifts by itself at the next sign-in", async () => {
    await db.user.update({ where: { id: ids.expired }, data: { banned: true, banReason: "temporary", banExpires: new Date(Date.now() - 60_000) } });
    const result = await signIn(ids.expired);
    assert.ok(result.token, "an expired ban does not block sign-in");
    const after = await db.user.findUniqueOrThrow({ where: { id: ids.expired }, select: { banned: true, banReason: true, banExpires: true } });
    assert.deepEqual([after.banned, after.banReason, after.banExpires], [false, null, null], "and the ban is cleared");
  });

  it("still blocks while the end date is in the future", async () => {
    await db.user.update({ where: { id: ids.expired }, data: { banned: true, banReason: "temporary", banExpires: new Date(Date.now() + 3_600_000) } });
    assert.ok(await failure(signIn(ids.expired)));
  });
});
