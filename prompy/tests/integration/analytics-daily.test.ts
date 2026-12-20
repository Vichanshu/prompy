// The daily analytics job (issue #103), against hand-counted events on days in
// the year 2020, so no real day is touched. Needs a migrated TEST database,
// never production. Removes everything it made.
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ quiet: true });
process.env.ANALYTICS_ENABLED = "on";
process.env.ANALYTICS_ALLOW_LOCAL = "on";
process.env.CRON_SECRET = "test-cron-secret-test-cron-secret-1";
delete process.env.VERCEL_ENV;

const { db } = await import("@/lib/db");
const { buildDay, runDailyAnalytics } = await import("@/lib/server/analytics/daily");
const { GET } = await import("@/app/api/internal/analytics-daily/route");

const run = randomBytes(4).toString("hex");
const DAY = "2020-03-08"; // a Sunday
const users: string[] = [];
const prompts: string[] = [];
const date = (day: string) => new Date(`${day}T00:00:00.000Z`);
const key = (letter: string) => letter.repeat(32);

async function user(label: string, createdAt: string, over: object = {}) {
  const id = `ad-${run}-${label}`;
  users.push(id);
  await db.user.create({ data: { id, name: "Daily test", email: `${id}@example.test`, emailVerified: true, createdAt: new Date(createdAt), ...over } });
  return id;
}
async function prompt(label: string, ownerId: string, createdAt = "2020-01-01T00:00:00Z") {
  const made = await db.prompt.create({ data: { slug: `ad-${run}-${label}`, ownerId, createdAt: new Date(createdAt) } });
  prompts.push(made.id);
  return made.id;
}
const event = (name: string, time: string, visitor: string, over: object = {}, day = DAY) =>
  db.analyticsEvent.create({
    data: { id: randomUUID(), name, version: 1, at: new Date(`${day}T${time}Z`), day: date(day), visitorKey: key(visitor), ...over },
  });
const rowsOf = (day = DAY) =>
  db.analyticsDaily.findMany({ where: { day: date(day) }, orderBy: [{ metric: "asc" }, { dimension: "asc" }, { label: "asc" }] });

let totals: Map<string, number>;
const total = (metric: string, dimension = "", label = "") => totals.get(`${metric}|${dimension}|${label}`);
const ids: Record<string, string> = {};
/** Cleanup touches nothing until the database has passed the checks. */
let safe = false;
let oldRuns: string[] = [];

before(async () => {
  assert.ok(process.env.DATABASE_URL, "needs a test database");
  assert.doesNotMatch(process.env.DATABASE_URL, /ep-curly-mode/, "never production");
  const past = { where: { day: { lt: date("2022-01-01") } } };
  assert.equal((await db.analyticsEvent.count(past)) + (await db.analyticsDaily.count(past)), 0, "2020 and 2021 must be empty");
  oldRuns = (await db.cronRun.findMany({ where: { jobName: "analytics-daily" }, select: { id: true } })).map((row) => row.id);
  safe = true;

  ids.creator = await user("creator", "2020-01-01T00:00:00Z");
  // Joined on the day itself: one from a campaign, one with no known visit. Staff are left out.
  ids.campaign = await user("campaign", `${DAY}T10:00:00Z`);
  await user("unknown", `${DAY}T11:00:00Z`);
  await user("staff", `${DAY}T11:00:00Z`, { role: "admin" });
  await db.analyticsSignupSource.create({ data: { userId: ids.campaign, route: "/prompt/[slug]", utmSource: "news" } });
  // Joined 7 days before: one copied, one made a prompt in time, one made it too late, one is not verified.
  const joined = "2020-03-01T12:00:00Z";
  for (const label of ["copied", "maker", "late", "unverified"]) {
    ids[label] = await user(label, joined, { emailVerified: label !== "unverified" });
    await db.analyticsSignupSource.create({ data: { userId: ids[label], route: "/", copiedInFirstWeek: label === "copied" } });
  }
  await prompt("maker", ids.maker, "2020-03-08T11:00:00Z");
  await prompt("late", ids.late, "2020-03-08T13:00:00Z");
  for (const [label, day] of [["copied", DAY], ["copied", "2020-03-04"], ["maker", DAY], ["late", "2020-02-20"], ["creator", "2020-02-01"]]) {
    await db.analyticsMemberDay.create({ data: { userId: ids[label], day: date(day) } });
  }

  const one = (ids.one = await prompt("one", ids.creator));
  const two = (ids.two = await prompt("two", ids.creator));
  const search = randomUUID();
  const view = { route: "/prompt/[slug]" };
  // Visitor a: a campaign landing sent to sign in, then a search, a prompt and a copy. 10 minutes.
  await event("page_view", "09:00:00", "a", { route: "/auth", utmSource: "news", device: "mobile", country: "IN", props: { intended: "/prompt/[slug]" } });
  await event("sign_in", "09:01:00", "a", { memberKey: key("1"), props: { method: "google" } });
  await event("search_performed", "09:02:00", "a", { memberKey: key("1"), searchId: search, props: { place: "explore", hasText: true, filters: ["hub", "tags"], results: "1-5", mode: "hybrid" } });
  await event("page_view", "09:03:00", "a", { ...view, memberKey: key("1"), promptId: one, searchId: search, device: "mobile", country: "IN", props: { from: "/explore" } });
  await event("prompt_copied", "09:04:00", "a", { memberKey: key("1"), promptId: one, props: { part: "main" } });
  await event("prompt_copied", "09:10:00", "a", { memberKey: key("1"), promptId: one, props: { part: "example" } });
  // Exactly 30 minutes later is a new session: direct, one event, no length.
  await event("page_view", "09:40:00", "a", { ...view, memberKey: key("1"), promptId: one, device: "mobile" });
  // Visitor b: a referral, a failed text search, a star. 29 minutes 59 seconds, still one session.
  await event("page_view", "12:00:00", "b", { route: "/", referrerHost: "google.com", device: "desktop" });
  await event("search_performed", "12:00:01", "b", { memberKey: key("2"), searchId: randomUUID(), props: { place: "hub", hasText: true, filters: [], results: "0", mode: "keyword" } });
  await event("page_view", "12:29:59", "b", { ...view, memberKey: key("2"), promptId: two, device: "desktop" });
  await event("star_changed", "12:29:59.500", "b", { memberKey: key("2"), promptId: two, props: { change: "added" } });
  // The creator on their own prompt: a page view, but not a prompt view or copy.
  await event("page_view", "13:00:00", "c", { ...view, memberKey: key("3"), promptId: one, isOwn: true, device: "desktop" });
  await event("prompt_copied", "13:00:10", "c", { memberKey: key("3"), promptId: one, isOwn: true, props: { part: "main" } });
  await event("prompt_submitted", "13:01:00", "c", { memberKey: key("3"), props: { submission: "new", access: "free" } });
  await event("library_action", "13:02:00", "c", { memberKey: key("3"), props: { action: "created" } });
  // A key with no page view is not a session.
  await event("star_changed", "14:00:00", "d", { memberKey: key("4"), promptId: one, props: { change: "removed" } });
  for (const [at, amount] of [100, 200, 300, 400, 500].entries()) {
    await event("web_vital", `13:00:2${at}`, "c", { route: "/", device: "desktop", props: { vital: "LCP", amount } });
  }
  await event("web_vital", "13:00:30", "c", { route: "/", device: "desktop", props: { vital: "CLS", amount: 0.125 } });
  await event("client_error", "13:00:40", "c", { route: "/explore", props: { error: "page" } });

  await buildDay(DAY);
  totals = new Map((await rowsOf()).map((row) => [`${row.metric}|${row.dimension}|${row.label}`, Number(row.total)]));
});

after(async () => {
  if (!safe) return db.$disconnect();
  const past = { day: { lt: date("2022-01-01") } };
  await db.analyticsEvent.deleteMany({ where: past });
  await db.analyticsDaily.deleteMany({ where: past });
  await db.analyticsStatus.deleteMany({ where: past });
  await db.analyticsSalt.deleteMany({ where: past });
  await db.cronRun.deleteMany({ where: { jobName: "analytics-daily", id: { notIn: oldRuns } } });
  await db.prompt.deleteMany({ where: { id: { in: prompts } } });
  await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
});

describe("a day's totals match the hand count", () => {
  const check = (title: string, expected: [string, string, string, number | undefined][]) =>
    it(title, () => {
      for (const [metric, dimension, label, value] of expected) assert.equal(total(metric, dimension, label), value, `${metric} ${dimension} ${label}`);
    });

  check("traffic", [
    ["page_views", "", "", 6], ["page_views", "area", "public", 2], ["page_views", "area", "app", 4],
    ["page_views", "route", "/prompt/[slug]", 4], ["page_views", "device", "mobile", 3], ["page_views", "country", "IN", 2],
    ["page_views", "country", "unknown", 4], ["visitors", "", "", 3], ["visitors", "device", "desktop", 2],
  ]);
  check("sessions and channels", [
    ["sessions", "", "", 4], ["sessions", "channel", "campaign", 1], ["sessions", "channel", "referral", 1], ["sessions", "channel", "direct", 2],
    ["sessions", "source", "news", 1], ["sessions", "referrer", "google.com", 1],
    ["sessions", "landing", "/prompt/[slug]", 3], ["sessions", "landing", "/auth", undefined], ["sessions", "landing", "/", 1],
    ["sessions", "exit", "/prompt/[slug]", 4], ["timed_sessions", "", "", 3],
    // 600 + 1799.5 + 120 seconds, rounded.
    ["timed_session_seconds", "", "", 2520],
  ]);
  check("members", [
    ["sign_ins", "", "", 1], ["sign_ins", "method", "google", 1],
    ["signups", "", "", 2], ["signups", "channel", "campaign", 1], ["signups", "channel", "unknown", 1],
    ["active_members_1", "", "", 2], ["active_members_7", "", "", 2], ["active_members_30", "", "", 3], ["returning_members", "", "", 1],
  ]);
  check("searches", [
    ["searches", "", "", 2], ["searches", "place", "hub", 1], ["searches", "results", "0", 1], ["searches", "filter", "tags", 1],
    ["text_searches", "", "", 2], ["text_searches_empty", "", "", 1], ["searches_opened", "", "", 1],
  ]);
  it("prompts, without the creator's own use", () => {
    assert.equal(total("prompt_views"), 3);
    assert.equal(total("prompt_views", "prompt", ids.one), 2);
    assert.equal(total("prompt_copies"), 2);
    assert.equal(total("prompt_copies", "part", "main"), 1);
    assert.deepEqual([total("prompt_viewers"), total("prompt_viewers_copied"), total("prompt_viewers_starred")], [2, 1, 1]);
    assert.equal(total("prompt_viewers_copied", "prompt", ids.one), 1);
    assert.deepEqual([total("stars_added"), total("stars_removed")], [1, 1]);
    assert.deepEqual([total("submissions", "kind", "new"), total("library_actions", "action", "created")], [1, 1]);
  });
  check("speed and errors", [
    ["vital_p75", "lcp", "", 400], ["vital_samples", "lcp", "", 5], ["vital_p75", "cls", "", 125], ["vital_p75", "lcp_route", "/", 400],
    ["client_errors", "", "", 1], ["client_errors", "route", "/explore", 1], ["server_errors", "", "", 0],
  ]);
  check("activation and weekly groups", [
    ["activation_members", "", "", 3], ["activated_members", "", "", 2],
    // The group of Monday 24 February holds everyone who joined on Sunday 1 March.
    ["retention_members", "week_1", "2020-02-24", 3], ["retained_members", "week_1", "2020-02-24", 2],
    ["retention_members", "week_0", "2020-03-02", 2], ["retained_members", "week_0", "2020-03-02", 0],
  ]);

  it("holds no key, account id or address", async () => {
    const text = JSON.stringify(await rowsOf(), (_, value) => (typeof value === "bigint" ? Number(value) : value));
    for (const secret of [key("a"), key("1"), ...users]) assert.ok(!text.includes(secret));
  });
});

describe("running the job", () => {
  const at = (day: string) => new Date(`${day}T02:00:00Z`);
  const later = () => Date.now() + 60_000;

  it("gives the same totals when a day is built twice, also at the same time", async () => {
    const first = await rowsOf();
    await Promise.all([buildDay(DAY), buildDay(DAY)]);
    assert.deepEqual(await rowsOf(), first);
  });

  it("keeps the old totals and marks the day when a build fails, then repairs it", async () => {
    const first = await rowsOf();
    const errors = console.error;
    console.error = () => undefined;
    try {
      const { totals: result } = await runDailyAnalytics(later(), at("2020-03-09"), async () => { throw new Error("down"); });
      assert.deepEqual([result.failed, result.done], [1, 0]);
    } finally {
      console.error = errors;
    }
    assert.deepEqual(await rowsOf(), first);
    const marks = () => db.analyticsStatus.count({ where: { day: date(DAY), kind: "incomplete" } });
    assert.equal(await marks(), 1);
    await buildDay(DAY);
    assert.equal(await marks(), 0);
    // A mark made during the day means events were lost, so a build leaves it.
    await db.analyticsStatus.create({ data: { day: date(DAY), kind: "incomplete", at: new Date(`${DAY}T20:00:00Z`) } });
    await buildDay(DAY);
    assert.equal(await marks(), 1);
  });

  it("catches up on missed days, and skips days with nothing collected", async () => {
    await event("page_view", "10:00:00", "a", { route: "/" }, "2020-03-05");
    const { totals: result } = await runDailyAnalytics(later(), at("2020-03-09"));
    assert.deepEqual([result.claimed, result.done], [2, 2]);
    assert.ok((await rowsOf("2020-03-05")).length > 0);
    assert.equal((await rowsOf("2020-03-06")).length, 0, "not available, not zero");
  });

  it("retries a marked day that already has totals, and a day too old for the usual window", async () => {
    await db.analyticsStatus.deleteMany({ where: { day: date(DAY), kind: "incomplete" } });
    await db.analyticsStatus.create({ data: { day: date(DAY), kind: "incomplete", at: new Date(`2020-03-09T02:00:00Z`) } });
    await event("page_view", "10:00:00", "a", { route: "/" }, "2020-01-15");
    const built: string[] = [];
    await runDailyAnalytics(later(), at("2020-03-20"), async (day) => void built.push(day));
    assert.ok(built.includes(DAY), "marked");
    assert.equal(built[0], "2020-01-15", "older than 30 days, events still there");
    await db.analyticsEvent.deleteMany({ where: { day: date("2020-01-15") } });
    await db.analyticsStatus.deleteMany({ where: { day: date(DAY), kind: "incomplete" } });
  });

  it("deletes each kind of row on time, and never events without totals", async () => {
    await event("page_view", "10:00:00", "a", { route: "/" }, "2020-03-01"); // no totals yet
    for (const day of ["2020-03-07", "2020-03-08", "2020-03-09"]) await db.analyticsSalt.create({ data: { day: date(day), salt: "0".repeat(64) } });
    const eventsOn = (day: string) => db.analyticsEvent.count({ where: { day: date(day) } });

    await runDailyAnalytics(later(), at("2020-03-09"), async () => undefined);
    assert.deepEqual((await db.analyticsSalt.findMany({ where: { day: { lt: date("2021-01-01") } } })).map((row) => row.day), [date("2020-03-09")]);

    await runDailyAnalytics(later(), at("2020-04-07"), async () => undefined);
    assert.ok((await eventsOn(DAY)) > 0, "30 days old: kept");
    await runDailyAnalytics(later(), at("2020-04-08"), async () => undefined);
    assert.equal(await eventsOn(DAY), 0, "31 days old: deleted");
    assert.equal(await eventsOn("2020-03-01"), 1, "no totals: kept");
    assert.ok((await rowsOf()).length > 0, "totals stay");

    const days = () => db.analyticsMemberDay.count({ where: { userId: { in: users } } });
    const before = await days();
    await runDailyAnalytics(later(), at("2021-03-07"), async () => undefined); // 400 days after 1 February 2020
    assert.equal(await days(), before);
    await runDailyAnalytics(later(), at("2021-03-08"), async () => undefined);
    assert.equal(await days(), before - 1);
  });
});

describe("the route", () => {
  const newRuns = () => db.cronRun.findMany({ where: { jobName: "analytics-daily", id: { notIn: oldRuns } } });

  it("answers 404 without the secret and changes nothing", async () => {
    for (const authorization of [null, "Bearer wrong", "Bearer "]) {
      const response = await GET(new Request("http://localhost/api/internal/analytics-daily", { headers: authorization ? { authorization } : {} }));
      assert.equal(response.status, 404);
    }
    assert.equal((await newRuns()).length, 0);
  });

  it("records a run with its counts", async (t) => {
    // The job works from the clock, so it is set to 2020 and cannot reach today's rows.
    t.mock.timers.enable({ apis: ["Date"], now: new Date("2020-06-01T02:00:00Z") });
    const response = await GET(new Request("http://localhost/api/internal/analytics-daily", { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } }));
    assert.equal(response.status, 200);
    t.mock.timers.reset();
    const [row] = await newRuns();
    assert.ok(row);
    assert.ok("prunedEvents" in (row.counts as object));
  });
});
