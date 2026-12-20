/** Server error counting against a Neon TEST branch (never production). */
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";

const url = process.env.DATABASE_URL;
if (!url || /ep-curly-mode/.test(url)) throw new Error("Set DATABASE_URL to a Neon TEST branch.");
process.env.ANALYTICS_ENABLED = "on";
process.env.ANALYTICS_ALLOW_LOCAL = "on";
delete process.env.VERCEL_ENV;

const { db } = await import("@/lib/db");
const { countRequestError } = await import("@/lib/server/analytics/errors");
const { makeKeys, utcDay } = await import("@/lib/server/analytics/store");

// An agent of its own, so only this run's rows are read and removed.
const agent = `Mozilla/5.0 (X11; Linux x86_64) error-test-${Date.now()} Chrome/130.0 Safari/537.36`;
const headers = { "user-agent": agent, "x-forwarded-for": "203.0.113.77", authorization: "Bearer secret-token" };
const since = new Date();
/** This run's key, so rows written by anything else are neither read nor removed. */
const { visitorKey } = await makeKeys(utcDay(since), headers["x-forwarded-for"], agent, null);
const mine = () => db.$queryRaw<{ route: string | null; props: unknown; visitor_key: string; member_key: string | null }[]>`
  SELECT "route", "props", "visitor_key", "member_key" FROM "analytics_event" WHERE "name" = 'server_error' AND "visitor_key" = ${visitorKey} AND "at" >= ${since}`;

after(async () => {
  await db.$executeRaw`DELETE FROM "analytics_event" WHERE "name" = 'server_error' AND "visitor_key" = ${visitorKey} AND "at" >= ${since}`;
  await db.$disconnect();
});

describe("server errors", () => {
  it("store the page pattern and kind, and nothing from the request", async () => {
    await countRequestError(headers, "/app/prompt/[slug]/page", "render");
    const rows = await mine();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].route, "/prompt/[slug]");
    assert.equal(rows[0].member_key, null);
    const stored = JSON.stringify(rows);
    for (const secret of ["203.0.113.77", "secret-token", "error-test"]) assert.ok(!stored.includes(secret), secret);
  });

  it("do not throw or count again when storing fails", async (t) => {
    // `db` reads its client from here: swap in one where every query fails.
    const holder = globalThis as unknown as { prisma: unknown };
    const real = holder.prisma;
    const fail = () => Promise.reject(new Error("down"));
    holder.prisma = { $executeRaw: fail, $queryRaw: fail };
    t.after(() => { holder.prisma = real; });
    const logged = t.mock.method(console, "error", () => undefined);
    await assert.doesNotReject(countRequestError(headers, "/app/explore/page", "render"));
    assert.equal(logged.mock.callCount(), 1, "logged once");
  });
});
