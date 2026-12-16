import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { countLines, isRunId, jobQuery, MISSED_AFTER_HOURS, missedState, parseJobFilters } from "@/lib/jobs/rules";
import { messageFor } from "@/lib/review/decision";
import { CRON_RETENTION_DAYS, cronRunCounts, SEARCH_INDEX_JOB } from "../../../prompy/lib/cron-run.ts";

const at = (iso: string) => new Date(iso);
const NOW = at("2026-12-17T12:00:00.000Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000);

describe("the missed-run badge", () => {
  it("is neutral when no scheduled run was ever recorded", () => {
    assert.deepEqual(missedState(null, null, NOW), { state: "none", since: null });
  });
  it("is fine for 26 hours after the last finished scheduled run, then missed", () => {
    assert.equal(missedState(hoursAgo(1), hoursAgo(100), NOW).state, "ok");
    assert.equal(missedState(hoursAgo(25), hoursAgo(100), NOW).state, "ok");
    assert.equal(missedState(hoursAgo(MISSED_AFTER_HOURS), hoursAgo(100), NOW).state, "ok", "exactly 26 hours is still on time");
    assert.equal(missedState(hoursAgo(27), hoursAgo(100), NOW).state, "missed");
    assert.equal(missedState(hoursAgo(500), hoursAgo(600), NOW).state, "missed");
  });
  it("counts from the first scheduled run when none ever finished", () => {
    assert.equal(missedState(null, hoursAgo(2), NOW).state, "ok", "just started, give it time");
    assert.equal(missedState(null, hoursAgo(30), NOW).state, "missed", "ran but never finished");
  });
});

describe("the counts shown", () => {
  it("writes known counts in plain words and shows only numbers and flags", () => {
    assert.deepEqual(countLines({ claimed: 5, done: 4, budgetReached: true, prunedRuns: 2, pending: 0 }), ["5 picked up", "4 done", "budget reached", "2 old runs removed", "0 still waiting"]);
    assert.deepEqual(countLines({ budgetReached: false }), []);
    assert.deepEqual(countLines({ someNewCount: 3 }), ["3 some new count"]);
    assert.deepEqual(countLines({ x: "<script>", y: null, z: { a: 1 }, __proto__: { claimed: 9 } }), []);
    assert.deepEqual(countLines(null), []);
    assert.deepEqual(countLines([1, 2]), []);
    assert.deepEqual(countLines("text"), []);
  });
});

describe("the page filters", () => {
  it("read known values and ignore the rest", () => {
    const f = parseJobFilters({ job: "search-index", trigger: "vercel-cron", state: "did_not_finish", from: "2026-12-01", to: "2026-02-30", offset: "50" });
    assert.deepEqual([f.job, f.trigger, f.state, f.fromText, f.to, f.offset], ["search-index", "vercel-cron", "did_not_finish", "2026-12-01", null, 50]);
    const bad = parseJobFilters({ job: "other", trigger: "x", state: "x", offset: "-1", from: "soon" });
    assert.deepEqual([bad.job, bad.trigger, bad.state, bad.offset, bad.from], [null, null, null, 0, null]);
    assert.equal(parseJobFilters({ offset: "2.5" }).offset, 0);
  });
  it("round-trip into a query string", () => {
    assert.equal(jobQuery(parseJobFilters({ trigger: "admin", state: "failed" })), "?trigger=admin&state=failed");
    assert.equal(jobQuery(parseJobFilters({}), 50), "?offset=50");
    assert.equal(jobQuery(parseJobFilters({})), "");
  });
});

describe("copies of the main app's rules", () => {
  it("the job name and retention come from the app's own file, and its counts filter agrees", () => {
    assert.equal(SEARCH_INDEX_JOB, "search-index");
    assert.equal(CRON_RETENTION_DAYS, 180);
    assert.deepEqual(cronRunCounts({ claimed: 1, bad: -1 }), { claimed: 1 });
  });
  it("messages are found by own key only", () => assert.ok(!messageFor("__proto__", { a: "b" })));
});

describe("isRunId", () => {
  it("accepts a canonical uuid in either case", () => {
    assert.equal(isRunId("0193a5b2-7c3d-7e11-8a42-5b1f0c9d2e77"), true);
    assert.equal(isRunId("0193A5B2-7C3D-7E11-8A42-5B1F0C9D2E77"), true);
  });
  it("rejects look-alikes that would fail the database cast", () => {
    assert.equal(isRunId("-".repeat(36)), false);
    assert.equal(isRunId("0193a5b27c3d7e118a425b1f0c9d2e77"), false);
    assert.equal(isRunId("0193a5b2-7c3d-7e11-8a42-5b1f0c9d2e7z"), false);
    assert.equal(isRunId(""), false);
  });
});
