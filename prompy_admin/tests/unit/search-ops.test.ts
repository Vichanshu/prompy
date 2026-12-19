import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { messageFor } from "@/lib/review/decision";
import { parseRunQuery, reindexBulkSchema, reindexOneSchema, retrySchema, runNowSchema } from "@/lib/search/actions";
import { barColor, budgetText, DAILY_TOKEN_CAP, formatTokens, levelFor, untilReset, usedPercent } from "@/lib/search/budget";
import { MODELS, parseSearchFilters, searchQuery } from "@/lib/search/filters";
import { checkRunSettings, parseRunResponse, SEARCH_ERRORS, shouldRunAgain } from "@/lib/search/run";
import { STAFF_ERRORS } from "@/lib/server/auth/staff-admin";
// The main app's own files: the admin copies must agree with them.
import * as appConfig from "../../../prompy/lib/search/config.ts";

describe("copies of the main app's search settings", () => {
  it("the daily cap and the model names match the app's own file", () => {
    assert.equal(DAILY_TOKEN_CAP, appConfig.DAILY_EMBED_TOKEN_BUDGET);
    assert.deepEqual([...MODELS], appConfig.EMBEDDING_MODELS.map((m) => m.key));
  });
});

describe("the usage bar", () => {
  it("fills with use, never below 0 or above 100", () => {
    assert.equal(usedPercent(0), 0);
    assert.equal(usedPercent(-5), 0);
    assert.equal(usedPercent(Number.NaN), 0);
    assert.equal(usedPercent(3_500_000), 50);
    assert.equal(usedPercent(DAILY_TOKEN_CAP), 100);
    assert.equal(usedPercent(DAILY_TOKEN_CAP * 3), 100);
  });
  it("moves calm, warm, hot, full at 60, 80 and 95 percent", () => {
    assert.deepEqual([0, 59.9, 60, 79.9, 80, 94.9, 95, 100].map(levelFor), ["calm", "calm", "warm", "warm", "hot", "hot", "full", "full"]);
  });
  it("shifts from green through amber into deepening red", () => {
    const rgb = (percent: number) => (barColor(percent).match(/\d+/g) ?? []).map(Number);
    const [r0, g0] = rgb(0);
    const [r60, g60] = rgb(60);
    const [r80, g80] = rgb(80);
    const [r100, g100] = rgb(100);
    assert.ok(g0 > r0, "green at the start");
    assert.ok(r60 > g60 && g60 > 100, "amber at 60");
    assert.ok(r80 > 200 && g80 < 100, "red at 80");
    assert.ok(r100 < r80 && g100 < g80, "darker red at the end");
    assert.equal(barColor(-10), barColor(0));
    assert.equal(barColor(500), barColor(100));
    // Smooth: neighbouring percents differ only a little.
    for (let p = 0; p < 100; p += 1) {
      const [a, b] = [rgb(p), rgb(p + 1)];
      for (let i = 0; i < 3; i += 1) assert.ok(Math.abs(a[i] - b[i]) <= 12, `step at ${p}`);
    }
  });
  it("writes the numbers out, with a warning only when close to full", () => {
    assert.equal(formatTokens(7_000_000), "7M");
    assert.equal(formatTokens(4_900_000), "4.9M");
    assert.equal(formatTokens(12_300), "12.3K");
    assert.equal(formatTokens(42), "42");
    assert.equal(budgetText(1_000_000).warning, null);
    assert.match(budgetText(1_000_000).summary, /1M of 7M estimated tokens used today \(14\.3%\)/);
    assert.match(budgetText(6_000_000).warning ?? "", /close/);
    assert.match(budgetText(6_900_000).warning ?? "", /keywords/);
  });
  it("counts down to the next UTC midnight", () => {
    assert.equal(untilReset(new Date("2026-12-16T18:48:00.000Z")), "5h 12m");
    assert.equal(untilReset(new Date("2026-12-16T23:59:30.000Z")), "0h 00m");
    assert.equal(untilReset(new Date("2026-12-16T00:00:00.000Z")), "24h 00m");
  });
});

describe("the page filters", () => {
  it("read known values and ignore the rest", () => {
    const f = parseSearchFilters({ tab: "log", q: " abc ", model: "bge-m3", outcome: "failed", from: "2026-12-01", to: "2026-02-30", offset: "100", job: "bogus" });
    assert.deepEqual([f.tab, f.q, f.model, f.outcome, f.job, f.fromText, f.to, f.offset], ["log", "abc", "bge-m3", "failed", null, "2026-12-01", null, 100]);
    const bad = parseSearchFilters({ tab: "x", q: "a", model: "gpt", offset: "-5", from: "tomorrow" });
    assert.deepEqual([bad.tab, bad.q, bad.model, bad.offset, bad.from], ["status", null, null, 0, null]);
    assert.equal(parseSearchFilters({ offset: "1.5" }).offset, 0);
    assert.equal(parseSearchFilters({ offset: "999999999" }).offset, 0);
  });
  it("round-trip into a query string", () => {
    const f = parseSearchFilters({ tab: "jobs", q: "abc", job: "failed" });
    assert.equal(searchQuery(f), "?tab=jobs&q=abc&job=failed");
    assert.equal(searchQuery(f, 50), "?tab=jobs&q=abc&job=failed&offset=50");
  });
});

describe("run now settings and answers", () => {
  const secret = "s".repeat(32);
  it("need both settings, a long secret and a safe address", () => {
    assert.deepEqual(checkRunSettings({}), { ok: false, reason: "not_set" });
    assert.deepEqual(checkRunSettings({ SEARCH_ADMIN_SECRET: secret }), { ok: false, reason: "bad_url" });
    assert.deepEqual(checkRunSettings({ PROMPY_APP_URL: "https://www.prompy.tech" }), { ok: false, reason: "bad_secret" });
    assert.deepEqual(checkRunSettings({ SEARCH_ADMIN_SECRET: "short", PROMPY_APP_URL: "https://www.prompy.tech" }), { ok: false, reason: "bad_secret" });
    assert.deepEqual(checkRunSettings({ SEARCH_ADMIN_SECRET: secret, PROMPY_APP_URL: "http://www.prompy.tech" }), { ok: false, reason: "bad_url" });
    assert.deepEqual(checkRunSettings({ SEARCH_ADMIN_SECRET: secret, PROMPY_APP_URL: "https://user:pw@www.prompy.tech" }), { ok: false, reason: "bad_url" });
    assert.deepEqual(checkRunSettings({ SEARCH_ADMIN_SECRET: secret, PROMPY_APP_URL: "not a url" }), { ok: false, reason: "bad_url" });
    assert.deepEqual(checkRunSettings({ SEARCH_ADMIN_SECRET: secret, PROMPY_APP_URL: "https://www.prompy.tech/anything?x=1" }), { ok: true, settings: { url: "https://www.prompy.tech/api/internal/search-index", secret } });
    assert.equal(checkRunSettings({ SEARCH_ADMIN_SECRET: secret, PROMPY_APP_URL: "http://localhost:3000" }).ok, true);
  });
  it("accept only the expected counts", () => {
    const good = { claimed: 4, done: 3, retried: 1, failed: 0, budgetReached: false, backlog: { pending: 9 } };
    assert.deepEqual(parseRunResponse(good), { claimed: 4, done: 3, retried: 1, failed: 0, budgetReached: false, pending: 9 });
    for (const bad of [null, "x", {}, { ...good, claimed: "4" }, { ...good, done: -1 }, { ...good, failed: 1.5 }, { ...good, budgetReached: "no" }, { ...good, claimed: 1e12 }]) assert.equal(parseRunResponse(bad), null);
    assert.equal(parseRunResponse({ ...good, backlog: undefined })?.pending, 0);
  });
  it("runs again only while it made progress and the budget lasts", () => {
    const base = { claimed: 5, done: 5, retried: 0, failed: 0, budgetReached: false, pending: 3 };
    assert.equal(shouldRunAgain(base), true);
    assert.equal(shouldRunAgain({ ...base, claimed: 0 }), false);
    assert.equal(shouldRunAgain({ ...base, budgetReached: true }), false);
    assert.equal(shouldRunAgain({ ...base, pending: 100 }), true);
  });
  it("reads a run's counts back from the page address, bounded", () => {
    assert.deepEqual(parseRunQuery({ claimed: "4", done: "3", retried: "1", failed: "0", pending: "9", budget: "1" }), { claimed: 4, done: 3, retried: 1, failed: 0, pending: 9, budgetReached: true });
    assert.equal(parseRunQuery({ claimed: "4", done: "x", retried: "1", failed: "0" }), null);
    assert.equal(parseRunQuery({ claimed: "99999999", done: "1", retried: "1", failed: "0" }), null);
  });
});

describe("forms and messages", () => {
  const id = "0197f1a0-0000-7000-8000-000000000001";
  it("re-index one prompt needs a real id; bulk needs a target, a mode and the confirmation", () => {
    assert.ok(reindexOneSchema.safeParse({ target: id }).success);
    assert.equal(reindexOneSchema.safeParse({ target: "all" }).success, false, "one prompt only");
    assert.equal(reindexOneSchema.safeParse({ target: id, force: "yes" }).success, false, "no force without a code");
    assert.ok(reindexBulkSchema.safeParse({ target: "all", force: "no", confirm: "yes" }).success);
    assert.ok(reindexBulkSchema.safeParse({ target: id, force: "yes", confirm: "yes" }).success);
    assert.equal(reindexBulkSchema.safeParse({ target: "all", force: "maybe", confirm: "yes" }).success, false);
    assert.equal(reindexBulkSchema.safeParse({ target: "all", force: "no" }).success, false);
    assert.ok(retrySchema.safeParse({ confirm: "yes" }).success);
    assert.equal(retrySchema.safeParse({}).success, false);
    assert.ok(runNowSchema.safeParse({}).success);
    assert.equal(runNowSchema.safeParse({ extra: 1 }).success, false);
  });
  it("every search error has a fixed message, found by own key only", () => {
    for (const key of Object.keys(SEARCH_ERRORS)) assert.ok(STAFF_ERRORS[key as keyof typeof STAFF_ERRORS], key);
    assert.ok(!messageFor("__proto__", STAFF_ERRORS));
    assert.ok(!JSON.stringify(SEARCH_ERRORS).match(/secret value|Bearer/i));
  });
});
