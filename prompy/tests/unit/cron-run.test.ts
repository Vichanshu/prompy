import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { CRON_RETENTION_DAYS, cronRunCounts, cronRunReason, cronRunStatus } from "@/lib/cron-run";

describe("the status a run gets", () => {
  const base = { claimed: 5, done: 5, retried: 0, failed: 0, budgetReached: false };
  it("is ok unless the budget ran out or jobs gave up", () => {
    assert.equal(cronRunStatus(base), "ok");
    assert.equal(cronRunStatus({ ...base, claimed: 0, done: 0 }), "ok", "an empty queue is a good run");
    assert.equal(cronRunStatus({ ...base, retried: 3 }), "ok", "jobs to retry later are normal");
    assert.equal(cronRunStatus({ ...base, failed: 1 }), "partial");
    assert.equal(cronRunStatus({ ...base, budgetReached: true }), "partial");
  });
  it("keeps runs for 180 days", () => assert.equal(CRON_RETENTION_DAYS, 180));
});

describe("the counts that are kept", () => {
  it("keeps whole numbers and flags only", () => {
    assert.deepEqual(cronRunCounts({ claimed: 4, budgetReached: true, pending: 0 }), { claimed: 4, budgetReached: true, pending: 0 });
    assert.deepEqual(cronRunCounts({ a: -1, b: 1.5, c: "9", d: null, e: Number.NaN, f: 2_000_000_000, g: { x: 1 }, h: [1] }), {});
    assert.deepEqual(cronRunCounts({ "bad key": 1, "1abc": 2, ok: 3 }), { ok: 3 });
  });
  it("is bounded in size", () => {
    const many = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`k${i}`, i]));
    assert.equal(Object.keys(cronRunCounts(many)).length, 20);
  });
});

describe("the reason stored for a failed run", () => {
  it("is the error's class name only, never its message", () => {
    const secret = "Bearer abc123 https://user:pw@example.com";
    assert.equal(cronRunReason(new TypeError(secret)), "unexpected TypeError");
    assert.ok(!cronRunReason(new Error(secret)).includes("abc123"));
    assert.equal(cronRunReason("a string with a token"), "unexpected error");
    assert.equal(cronRunReason(null), "unexpected error");
    const odd = new Error("x");
    odd.name = "bad name with spaces and a token";
    assert.equal(cronRunReason(odd), "unexpected error");
  });
});
