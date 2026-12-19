import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { changeText, durationText, fillDays, MAX_DAYS, parseRange } from "@/lib/analytics/range";

const NOW = new Date("2026-12-19T10:30:00Z");

describe("parseRange", () => {
  it("defaults to 30 UTC days including today, compared with the 30 before", () => {
    const r = parseRange({}, NOW);
    assert.deepEqual([r.from, r.to, r.days, r.preset, r.includesToday, r.problem], ["2026-11-20", "2026-12-19", 30, 30, true, null]);
    assert.equal(r.start.toISOString(), "2026-11-20T00:00:00.000Z");
    assert.equal(r.end.toISOString(), "2026-12-20T00:00:00.000Z");
    assert.deepEqual([r.previous.from, r.previous.to], ["2026-10-21", "2026-11-19"]);
    assert.equal(r.previous.end.getTime(), r.start.getTime());
  });
  it("accepts only the listed presets", () => {
    assert.equal(parseRange({ days: "7" }, NOW).from, "2026-12-13");
    assert.equal(parseRange({ days: ["90", "7"] }, NOW).days, 90);
    for (const days of ["8", "0", "-7", "7 ", "x"]) assert.equal(parseRange({ days }, NOW).days, 30);
  });
  it("reads a custom range, both ends included", () => {
    const r = parseRange({ from: "2026-12-01", to: "2026-12-03", days: "7" }, NOW);
    assert.deepEqual([r.days, r.preset, r.includesToday, r.problem], [3, null, false, null]);
    assert.deepEqual([r.previous.from, r.previous.to], ["2026-11-28", "2026-11-30"]);
    assert.equal(parseRange({ from: "2026-12-19", to: "2026-12-19" }, NOW).days, 1);
    assert.equal(parseRange({ from: "2026-12-10" }, NOW).to, "2026-12-19");
  });
  it("falls back to 30 days and says why when the range cannot be used", () => {
    const bad = [
      { from: "2026-02-30", to: "2026-03-01" },
      { to: "2026-12-01" },
      { from: "2026-12-05", to: "2026-12-01" },
      { from: "2026-12-01", to: "2026-12-20" },
      { from: "2025-01-01", to: "2026-12-01" },
      { from: "0000-01-01", to: "0000-01-02" },
      { from: "' OR 1=1", to: "2026-12-01" },
    ];
    for (const params of bad) {
      const r = parseRange(params, NOW);
      assert.equal(r.days, 30, JSON.stringify(params));
      assert.ok(r.problem, JSON.stringify(params));
    }
  });
  it("allows the longest range and refuses one day more", () => {
    assert.equal(parseRange({ from: "2025-12-19", to: "2026-12-19" }, NOW).days, MAX_DAYS);
    assert.ok(parseRange({ from: "2025-12-18", to: "2026-12-19" }, NOW).problem);
  });
});

describe("fillDays", () => {
  it("gives every day a row, with 0 where nothing happened", () => {
    const r = parseRange({ from: "2026-12-01", to: "2026-12-03" }, NOW);
    assert.deepEqual(fillDays(r, [{ day: "2026-12-02", n: 4 }], { n: 0 }), [
      { day: "2026-12-01", n: 0 },
      { day: "2026-12-02", n: 4 },
      { day: "2026-12-03", n: 0 },
    ]);
  });
});

describe("wording", () => {
  it("gives the change in counts, never a percentage", () => {
    assert.equal(changeText(5, 2), "3 more than the period before (2)");
    assert.equal(changeText(1, 2), "1 fewer than the period before (2)");
    assert.equal(changeText(0, 0), "same as the period before (0)");
  });
  it("keeps not measured apart from a short time", () => {
    assert.equal(durationText(null), null);
    assert.equal(durationText(0), "under 1 min");
    assert.equal(durationText(1800), "30 min");
    assert.equal(durationText(3 * 3600), "3 h");
    assert.equal(durationText(3 * 86400), "3 days");
  });
});
