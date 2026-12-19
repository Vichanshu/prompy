// The analytics endpoint and its tables (issues #99, #100). Needs a migrated
// TEST database, never production. Removes everything it made.
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ quiet: true });
process.env.ANALYTICS_ENABLED = "on";
process.env.ANALYTICS_ALLOW_LOCAL = "on";
process.env.BETTER_AUTH_URL = "http://localhost:3000";
delete process.env.VERCEL_ENV;

const { db } = await import("@/lib/db");
const { publishForTest } = await import("../support/workflow");
const { collectEvents } = await import("@/lib/server/analytics/collect");
const { DAY_KEY, LIMITS } = await import("@/lib/server/analytics/settings");
const { utcDay } = await import("@/lib/server/analytics/store");
const { keepSignupSource, storeServerEvent } = await import("@/lib/server/analytics/record");
const { starPrompt, unstarPrompt } = await import("@/lib/server/stars");
const { POST } = await import("@/app/api/events/route");

const run = randomBytes(4).toString("hex");
const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const today = new Date(`${utcDay(new Date())}T00:00:00.000Z`);
const member = { id: `an-${run}-member`, role: "user", emailVerified: true };
const owner = { id: `an-${run}-owner`, role: "user", emailVerified: true };
const ids: string[] = [];
const prompts: Record<string, string> = {};
let address = 0;

type Viewer = { id: string; role: string; emailVerified: boolean } | null;
type Options = { viewer?: Viewer; headers?: Record<string, string | null>; body?: string };

const event = (name: string, data: object, id = randomUUID()) => {
  ids.push(id);
  return { id, name, version: 1, data };
};
const view = (data: object = {}) => event("page_view", { route: "/", ...data });

function makeRequest(events: object[], { headers = {}, body }: Options = {}) {
  const all: Record<string, string | null> = {
    origin: "http://localhost:3000", "user-agent": CHROME, "x-real-ip": `203.0.113.${address}`, ...headers,
  };
  return new Request("http://localhost:3000/api/events", {
    method: "POST",
    headers: Object.entries(all).filter((entry): entry is [string, string] => entry[1] !== null),
    body: body ?? JSON.stringify({ events }),
  });
}
const send = (events: object[], options: Options = {}) =>
  collectEvents(makeRequest(events, options), async () => options.viewer ?? null);
const stored = (...events: { id: string }[]) =>
  db.analyticsEvent.findMany({ where: { id: { in: events.map((e) => e.id) } }, orderBy: { name: "asc" } });

async function makePrompt(label: string, state: "published" | "private" | "draft" | "sample") {
  const prompt = await db.prompt.create({
    data: { slug: `an-${run}-${label}`, ownerId: owner.id, type: "prompt", isSeed: state === "sample" },
  });
  const revision = await db.promptRevision.create({
    data: { promptId: prompt.id, version: 1, authorId: owner.id, title: "Analytics test", body: { create: { body: "body" } } },
  });
  if (state !== "draft") await publishForTest(db, prompt.id, revision.id);
  if (state === "private") await db.prompt.update({ where: { id: prompt.id }, data: { status: "archived", visibility: "private" } });
  prompts[label] = prompt.id;
}

let dayCounter: { key: string; windowStart: Date; count: number } | null = null;
let wasIncomplete = false;

/** Cleanup touches nothing until the database has passed the checks and been looked at. */
let ready = false;

before(async () => {
  assert.ok(process.env.DATABASE_URL, "needs a test database");
  assert.doesNotMatch(process.env.DATABASE_URL, /ep-curly-mode/, "never production");
  for (const { id } of [member, owner]) {
    await db.user.create({ data: { id, name: "Analytics test", email: `${id}@example.test`, emailVerified: true } });
  }
  await makePrompt("public", "published");
  await makePrompt("private", "private");
  await makePrompt("draft", "draft");
  await makePrompt("sample", "sample");
  dayCounter = await db.apiRateLimit.findUnique({ where: { key: DAY_KEY } });
  wasIncomplete = (await db.analyticsStatus.count({ where: { day: today, kind: "incomplete" } })) > 0;
  // Only now are both known, and nothing shared has been changed yet.
  ready = true;
});

beforeEach(() => {
  address += 1;
});

after(async () => {
  if (!ready) return db.$disconnect();
  const keys = await db.analyticsEvent.findMany({ where: { id: { in: ids } }, select: { visitorKey: true }, distinct: ["visitorKey"] });
  await db.apiRateLimit.deleteMany({ where: { key: { in: keys.map((row) => `events:m:${row.visitorKey}`) } } });
  await db.apiRateLimit.deleteMany({ where: { key: DAY_KEY } });
  if (dayCounter) await db.apiRateLimit.create({ data: dayCounter });
  if (!wasIncomplete) await db.analyticsStatus.deleteMany({ where: { day: today, kind: "incomplete" } });
  await db.analyticsEvent.deleteMany({ where: { id: { in: ids } } });
  await db.prompt.deleteMany({ where: { id: { in: Object.values(prompts) } } });
  await db.user.deleteMany({ where: { id: { in: [member.id, owner.id] } } });
  await db.$disconnect();
});

describe("collecting events", () => {
  it("stores a signed-out page view with what the request says, not the body", async () => {
    const e = view({ referrerHost: "www.google.com", utmSource: "newsletter", device: "tv", country: "US", memberKey: "x" });
    await send([e], { headers: { "x-vercel-ip-country": "IN" } });
    const [row] = await stored(e);
    assert.equal(row.route, "/");
    assert.deepEqual([row.device, row.browser, row.os, row.country], ["desktop", "chrome", "windows", "IN"]);
    assert.deepEqual([row.referrerHost, row.utmSource, row.memberKey, row.isOwn], ["google.com", "newsletter", null, false]);
    assert.deepEqual(row.props, {});
    assert.equal(row.day.getTime(), today.getTime());
    assert.equal(await db.analyticsStatus.count({ where: { kind: "started" } }) > 0, true);
  });

  it("counts a repeat of the same event id once", async () => {
    const e = view();
    await send([e]);
    await Promise.all([send([e]), send([e, e])]);
    assert.equal((await stored(e)).length, 1);
  });

  it("gives one visitor one key for the day, and others another", async () => {
    const [a, b, c] = [view(), view(), view()];
    await send([a]);
    await send([b], { viewer: member });
    await send([c], { headers: { "x-real-ip": "198.51.100.7" } });
    const [rowA, rowB, rowC] = await Promise.all([a, b, c].map(async (e) => (await stored(e))[0]));
    assert.equal(rowA.visitorKey, rowB.visitorKey, "signing in keeps the visit together");
    assert.notEqual(rowA.visitorKey, rowC.visitorKey);
    assert.match(rowB.memberKey ?? "", /^[0-9a-f]{32}$/);
    assert.equal(await db.analyticsMemberDay.count({ where: { userId: member.id, day: today } }), 1);
  });

  it("keeps member events for members only", async () => {
    const search = () => event("search_performed", { searchId: randomUUID(), place: "explore", hasText: true, filters: ["hub"], results: "0", mode: "keyword" });
    const [guest, unverified, signedIn] = [search(), search(), search()];
    await send([guest]);
    await send([unverified], { viewer: { ...member, emailVerified: false } });
    await send([signedIn], { viewer: member });
    const rows = await stored(guest, unverified, signedIn);
    assert.deepEqual(rows.map((row) => row.id), [signedIn.id]);
    assert.deepEqual(rows[0].props, { place: "explore", hasText: true, filters: ["hub"], results: "0", mode: "keyword" });
  });

  it("names only prompts and hubs anyone can see", async () => {
    const good = view({ route: "/prompt/[slug]", promptId: prompts.public });
    const hidden = ["private", "draft", "sample"].map((label) => view({ route: "/prompt/[slug]", promptId: prompts[label] }));
    const hub = view({ route: "/hubs/[slug]", hubId: randomUUID() });
    await send([good, ...hidden, hub], { viewer: owner });
    const [row] = await stored(good);
    assert.deepEqual([row.promptId, row.isOwn], [prompts.public, true], "an owner's view is marked");
    for (const other of await stored(...hidden, hub)) assert.deepEqual([other.promptId, other.hubId, other.isOwn], [null, null, false]);
    assert.equal((await stored(...hidden, hub)).length, 4);

    const copies = [prompts.public, prompts.private].map((promptId) => event("prompt_copied", { promptId, part: "main" }));
    await send(copies, { viewer: member });
    assert.deepEqual((await stored(...copies)).map((r) => [r.promptId, r.isOwn]), [[prompts.public, false]]);
  });

  it("drops staff, bots, automated browsers, privacy signals and other sites", async () => {
    const dropped: [string, Options][] = [
      ["reviewer", { viewer: { ...member, role: "reviewer" } }],
      ["superadmin among roles", { viewer: { ...member, role: "user,superadmin" } }],
      ["bot", { headers: { "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)" } }],
      ["headless", { headers: { "user-agent": CHROME.replace("Chrome/", "HeadlessChrome/") } }],
      ["do not track", { headers: { dnt: "1" } }],
      ["global privacy control", { headers: { "sec-gpc": "1" } }],
      ["other origin", { headers: { origin: "https://evil.example" } }],
      ["no origin", { headers: { origin: null } }],
    ];
    for (const [label, options] of dropped) {
      const e = view();
      await send([e], options);
      assert.equal((await stored(e)).length, 0, label);
    }
  });

  it("stores nothing while the switch is off", async () => {
    const e = view();
    process.env.ANALYTICS_ENABLED = "off";
    try {
      await send([e]);
    } finally {
      process.env.ANALYTICS_ENABLED = "on";
    }
    assert.equal((await stored(e)).length, 0);
  });

  it("stores no address, email, query string, search text or browser string", async () => {
    const secrets = ["203.0.113.", "someone@mail.example", "?token=", "my secret search", "Mozilla", "AppleWebKit", member.id];
    const e = view({
      referrerHost: "https://mail.example/inbox?token=abc", utmSource: "someone@mail.example", utmCampaign: "x?token=abc",
      q: "my secret search", url: "/explore?q=my secret search", email: "someone@mail.example", from: "/explore?q=my secret search",
    });
    const search = event("search_performed", {
      searchId: randomUUID(), place: "explore", hasText: true, results: "0", mode: "keyword",
      filters: ["my secret search"], text: "my secret search",
    });
    await send([e, search], { viewer: member });
    const rows = await db.$queryRaw<{ row: string }[]>`
      SELECT to_jsonb(a)::text AS "row" FROM "analytics_event" a WHERE a."id" = ANY(${ids}::uuid[])`;
    assert.ok(rows.length >= 2);
    for (const { row } of rows) for (const secret of secrets) assert.ok(!row.includes(secret), secret);
  });
});

describe("events the server sees", () => {
  const headers = (over: Record<string, string> = {}) => new Headers({ "user-agent": CHROME, "x-real-ip": `203.0.113.${address}`, ...over });
  const starEvents = (promptId: string) => db.analyticsEvent.findMany({ where: { name: "star_changed", promptId }, orderBy: { at: "asc" } });

  it("records a star only when a row was really added or removed", async () => {
    const changes: string[] = [];
    const star = () => starPrompt(member.id, prompts.public, () => void changes.push("added"));
    const unstar = () => unstarPrompt(member.id, prompts.public, () => void changes.push("removed"));
    await Promise.all([star(), star()]);
    await star();
    await unstar();
    await unstar();
    assert.deepEqual(changes, ["added", "removed"]);
  });

  it("stores the event with the same keys as the visitor's page views", async () => {
    const e = view();
    await send([e], { viewer: member });
    await storeServerEvent(headers(), member.id, "star_changed", { promptId: prompts.public, change: "added" });
    const [row] = await starEvents(prompts.public);
    const [page] = await stored(e);
    assert.deepEqual([row.visitorKey, row.memberKey, row.isOwn, row.props], [page.visitorKey, page.memberKey, false, { change: "added" }]);
    await db.analyticsEvent.deleteMany({ where: { promptId: prompts.public, name: "star_changed" } });
  });

  it("skips staff, bots, privacy signals, hidden prompts and values off the list", async () => {
    const count = () => db.analyticsEvent.count({ where: { name: { in: ["star_changed", "sign_in"] }, day: today } });
    const first = await count();
    await db.user.update({ where: { id: owner.id }, data: { role: "reviewer" } });
    try {
      await storeServerEvent(headers(), owner.id, "sign_in", { method: "email" });
    } finally {
      await db.user.update({ where: { id: owner.id }, data: { role: "user" } });
    }
    await storeServerEvent(headers({ dnt: "1" }), member.id, "sign_in", { method: "email" });
    await storeServerEvent(headers({ "user-agent": "curl/8.0.1 something long" }), member.id, "sign_in", { method: "email" });
    await storeServerEvent(headers(), member.id, "sign_in", { method: "carrier-pigeon" });
    await storeServerEvent(headers(), member.id, "star_changed", { promptId: prompts.private, change: "added" });
    assert.equal(await count(), first);
  });

  it("never holds which private prompt was used", async () => {
    await storeServerEvent(headers(), member.id, "library_action", { action: "created", promptId: prompts.private, title: "Analytics test" });
    const key = (await db.analyticsEvent.findFirst({ where: { name: "library_action" }, orderBy: { at: "desc" } }))!;
    assert.deepEqual([key.promptId, key.props], [null, { action: "created" }]);
    await db.analyticsEvent.delete({ where: { id: key.id } });
  });
});

describe("a repeated event", () => {
  it("adds no activity day", async () => {
    const e = view();
    await send([e], { viewer: member });
    const days = () => db.analyticsMemberDay.count({ where: { userId: member.id } });
    await db.analyticsMemberDay.deleteMany({ where: { userId: member.id } });
    await send([e], { viewer: member });
    assert.equal(await days(), 0);
  });
});

describe("a new account", () => {
  const headers = () => new Headers({ "user-agent": CHROME, "x-real-ip": `203.0.113.${address}` });
  const source = (userId: string) => db.analyticsSignupSource.findUnique({ where: { userId } });

  it("keeps the day's first visit, once, and the page that was wanted", async () => {
    const first = view({ route: "/auth", intended: "/prompt/[slug]", utmSource: "news", referrerHost: "mail.example" });
    await send([first]);
    await send([view({ route: "/auth/register", utmSource: "other" })]);
    await keepSignupSource(headers(), member.id);
    await send([view()]);
    await keepSignupSource(headers(), member.id);
    const row = await source(member.id);
    assert.deepEqual([row?.route, row?.utmSource, row?.referrerHost], ["/prompt/[slug]", "news", "mail.example"]);
  });

  it("gets its source, and its sign-in counted, through the real sign-up and sign-in", async () => {
    const { auth } = await import("@/lib/auth/server");
    const email = `an-${run}-new@example.test`;
    const password = randomBytes(12).toString("hex");
    const call = (path: string, body: object) =>
      auth.handler(new Request(`http://localhost:3000/api/auth${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:3000", "user-agent": CHROME, "x-real-ip": `203.0.113.${address}` },
        body: JSON.stringify(body),
      }));
    const eventually = async <T>(read: () => Promise<T | null>) => {
      for (let tries = 0; tries < 40; tries++) {
        const found = await read();
        if (found) return found;
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      return null;
    };
    await send([view({ route: "/auth/register", utmSource: "poster" })]);
    const log = console.log;
    console.log = () => undefined; // the development mailer prints the link
    try {
      assert.equal((await call("/sign-up/email", { name: "New", email, password })).status, 200);
      const user = (await db.user.findUnique({ where: { email } }))!;
      assert.equal((await eventually(() => source(user.id)))?.utmSource, "poster");
      await db.user.update({ where: { email }, data: { emailVerified: true } });
      assert.equal((await call("/sign-in/email", { email, password })).status, 200);
      const visitor = (await stored(...ids.slice(-1).map((id) => ({ id }))))[0].visitorKey;
      const signIn = await eventually(() => db.analyticsEvent.findFirst({ where: { name: "sign_in", visitorKey: visitor } }));
      assert.deepEqual(signIn?.props, { method: "email" });
      await db.analyticsEvent.delete({ where: { id: signIn!.id } });
    } finally {
      console.log = log;
      await db.user.deleteMany({ where: { email } });
    }
  });

  it("keeps an empty row when there was no visit", async () => {
    await keepSignupSource(headers(), owner.id);
    const row = await source(owner.id);
    assert.ok(row);
    assert.deepEqual([row.route, row.utmSource, row.referrerHost], [null, null, null]);
  });

  it("remembers only that someone else's prompt was copied in the first week", async () => {
    const copy = () => event("prompt_copied", { promptId: prompts.public, part: "main" });
    await send([copy()], { viewer: owner });
    assert.equal((await source(owner.id))?.copiedInFirstWeek, false, "their own prompt");
    await db.analyticsSignupSource.update({ where: { userId: member.id }, data: { createdAt: new Date(Date.now() - 8 * 86_400_000) } });
    await send([copy()], { viewer: member });
    assert.equal((await source(member.id))?.copiedInFirstWeek, false, "after the first week");
    await db.analyticsSignupSource.update({ where: { userId: member.id }, data: { createdAt: new Date() } });
    await send([copy()], { viewer: member });
    assert.equal((await source(member.id))?.copiedInFirstWeek, true);
  });
});

describe("limits", () => {
  it("stops one visitor after a minute's allowance", async () => {
    const events = Array.from({ length: LIMITS.perVisitorMinute + 10 }, () => view());
    for (let at = 0; at < events.length; at += 10) await send(events.slice(at, at + 10));
    const count = (await stored(...events)).length;
    // A minute may turn over while this runs, which gives a second allowance.
    assert.ok(count === LIMITS.perVisitorMinute || count === events.length, String(count));
  });

  it("stops at the day's total and marks the day incomplete", async () => {
    const e = view();
    await db.apiRateLimit.upsert({
      where: { key: DAY_KEY },
      create: { key: DAY_KEY, windowStart: today, count: LIMITS.perDay },
      update: { windowStart: today, count: LIMITS.perDay },
    });
    await send([e]);
    assert.equal((await stored(e)).length, 0);
    assert.equal(await db.analyticsStatus.count({ where: { day: today, kind: "incomplete" } }), 1);
    await db.apiRateLimit.delete({ where: { key: DAY_KEY } });
  });
});

describe("the route", () => {
  it("always answers 204 with no body", async () => {
    const good = view();
    const requests = [
      makeRequest([good]),
      makeRequest([], { body: "not json" }),
      makeRequest([], { body: JSON.stringify({ events: [view({ pad: "x".repeat(9_000) })] }) }),
      makeRequest([view()], { headers: { origin: "https://evil.example" } }),
    ];
    for (const request of requests) {
      const response = await POST(request);
      assert.equal(response.status, 204);
      assert.equal(await response.text(), "");
    }
    assert.equal((await stored(good)).length, 1);
  });

  it("answers 204 when the database fails", async () => {
    const cached = globalThis as unknown as { prisma?: unknown };
    const real = cached.prisma;
    const errors: string[] = [];
    const log = console.error;
    console.error = (...args: unknown[]) => void errors.push(args.join(" "));
    cached.prisma = new Proxy({}, { get: () => { throw new Error("connection refused for postgresql://secret"); } });
    try {
      assert.equal((await POST(makeRequest([view()]))).status, 204);
    } finally {
      cached.prisma = real;
      console.error = log;
    }
    assert.equal(errors.length, 1);
    assert.doesNotMatch(errors[0], /secret/);
  });
});

describe("the tables", () => {
  const insert = (over: Record<string, unknown>) => {
    const id = randomUUID();
    ids.push(id);
    const now = new Date();
    return db.analyticsEvent.create({
      data: { id, name: "page_view", version: 1, at: now, day: new Date(`${utcDay(now)}T00:00:00.000Z`), visitorKey: "a".repeat(32), ...over } as never,
    });
  };

  it("refuse unknown names, oversized fields and anything that is not a key", async () => {
    await insert({});
    for (const bad of [
      { name: "made_up" }, { props: { text: "x".repeat(600) } }, { props: ["x"] }, { referrerHost: "a.com/x" },
      { referrerHost: `${"a".repeat(100)}.com` }, { utmSource: "a@b.co" }, { utmCampaign: "x".repeat(51) },
      { route: "/explore?q=x" }, { country: "India" }, { device: "tv" }, { visitorKey: "203.0.113.9" },
      { memberKey: member.id }, { day: new Date("2020-01-01T00:00:00.000Z") },
    ]) await assert.rejects(insert(bad), () => true, JSON.stringify(bad));
  });

  it("delete a member's days and source with the account, and unlink a deleted prompt", async () => {
    const id = `an-${run}-gone`;
    await db.user.create({ data: { id, name: "Gone", email: `${id}@example.test` } });
    await db.analyticsMemberDay.create({ data: { userId: id, day: today } });
    await db.analyticsSignupSource.create({ data: { userId: id, route: "/auth/register", utmSource: "newsletter" } });
    await db.user.delete({ where: { id } });
    assert.equal(await db.analyticsMemberDay.count({ where: { userId: id } }), 0);
    assert.equal(await db.analyticsSignupSource.count({ where: { userId: id } }), 0);

    const prompt = await db.prompt.create({ data: { slug: `an-${run}-gone`, ownerId: owner.id } });
    const row = await insert({ promptId: prompt.id });
    await db.prompt.delete({ where: { id: prompt.id } });
    assert.equal((await stored(row))[0].promptId, null);
  });
});
