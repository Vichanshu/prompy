import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parseRange } from "@/lib/analytics/range";
import { exportCsv } from "@/lib/analytics/export";
import { breakdown, cohorts, compareNote, coverage, dailyAverage, latest, latestDay, rate, series, sum, todayState, valueSeries, type TotalRow } from "@/lib/analytics/totals";

const range = parseRange({ from: "2001-03-10", to: "2001-03-12" }, new Date());
const row = (day: string, metric: string, total: number, dimension = "", label = ""): TotalRow => ({ day, metric, dimension, label, total });
const rows = [
  row("2001-03-10", "page_views", 4), row("2001-03-10", "searches", 2), row("2001-03-10", "page_views", 3, "route", "/"),
  row("2001-03-11", "page_views", 0),
  row("2001-03-07", "page_views", 10), row("2001-03-10", "page_views", 1, "route", "/explore"),
];

describe("daily totals", () => {
  it("keeps zero and not measured apart", () => {
    const values = (metric: string) => series(rows, range, metric).map((point) => point.value);
    assert.deepEqual(values("page_views"), [4, 0, null]);
    assert.deepEqual(values("searches"), [2, 0, null]);
    assert.equal(sum(series([], range, "searches")), null);
    assert.equal(dailyAverage(series([], range, "searches")), null);
  });

  it("sums, averages and takes the last measured day", () => {
    const points = series(rows, range, "page_views");
    assert.deepEqual([sum(points), dailyAverage(points), latest(points)], [4, 2, 0]);
  });

  it("compares by the average day, and says when there is nothing to compare", () => {
    const now = series(rows, range, "page_views");
    assert.equal(compareNote(now, series(rows, range.previous, "page_views")), "2 a day on average, 10 in the period before");
    assert.match(compareNote(now, series([], range.previous, "page_views")), /No measured day/);
  });

  it("adds up labels inside the range only, largest first", () => {
    assert.deepEqual(breakdown(rows, range, "page_views", "route"), [{ label: "/", total: 3 }, { label: "/explore", total: 1 }]);
    assert.deepEqual(breakdown(rows, range.previous, "page_views", "route"), []);
  });

  it("gives no rate without a denominator", () => {
    assert.deepEqual(rate(1, 3), { value: "33%", note: "1 of 3" });
    assert.equal(rate(0, 0), null);
    assert.equal(rate(null, 5), null);
    assert.equal(rate(0, 5)?.value, "0%");
  });

  it("lays weekly groups out by week", () => {
    const groups = cohorts([
      row("2001-03-04", "retention_members", 7, "week_0", "2001-02-26"),
    ], range);
    assert.deepEqual(groups, [], "both Sundays are before the period");
    const later = parseRange({ from: "2001-03-10", to: "2001-03-12" }, new Date());
    assert.deepEqual(cohorts([
      row("2001-03-11", "retention_members", 5, "week_1", "2001-02-26"),
      row("2001-03-11", "retained_members", 2, "week_1", "2001-02-26"),
      row("2001-03-04", "retention_members", 7, "week_0", "2001-02-26"),
    ], later), [{ week: "2001-02-26", members: [null, 5], retained: [null, 2] }]);
  });

  it("does not call a day with nothing counted zero", () => {
    const today = { page_views: 0, visitors: 0, sign_ins: 0, searches: 0, prompt_copies: 0 };
    const started = { day: "2001-03-01", kind: "started" };
    assert.equal(todayState([], today), "never");
    assert.equal(todayState([started], today), "nothing");
    assert.equal(todayState([started], { ...today, page_views: 2 }), "counted");
    assert.equal(todayState([started, { day: "2001-03-05", kind: "stopped" }, { day: "2001-03-06", kind: "incomplete" }], today), "off");
  });

  it("says since when, and which days are missing or incomplete, leaving today out", () => {
    const statuses = [{ day: "2001-03-09", kind: "started" }, { day: "2001-03-11", kind: "incomplete" }, { day: "2001-01-01", kind: "incomplete" }];
    assert.deepEqual(coverage(rows, statuses, range, "2001-03-12"), { since: "2001-03-09", measured: 2, missing: 0, incomplete: ["2001-03-11"] });
    assert.deepEqual(coverage(rows, [], range, "2001-03-13"), { since: null, measured: 2, missing: 1, incomplete: [] });
  });
});

describe("speed numbers and the CSV export", () => {
  it("leaves a day without a percentile empty rather than 0", () => {
    const speed = [row("2001-03-10", "vital_p75", 900, "lcp")];
    assert.deepEqual(valueSeries(speed, range, "vital_p75", "lcp").map((p) => p.value), [900, null, null]);
    assert.deepEqual(latestDay(valueSeries(speed, range, "vital_p75", "lcp")), { day: "2001-03-10", value: 900 });
  });

  it("writes empty cells for days that were not measured, 0 for measured days, and disarms formulas", () => {
    const exported = exportCsv(
      [row("2001-03-10", "searches", 2), row("2001-03-10", "searches", 1, "filter", "=HYPERLINK(1)")],
      range, ["searches", "vital_p75"], new Set(["2001-03-10", "2001-03-11"]),
    );
    assert.deepEqual(exported.csv.trim().split("\r\n"), [
      "day (UTC),metric,breakdown,value,total",
      "2001-03-10,searches,,,2",
      "2001-03-10,searches,filter,'=HYPERLINK(1),1",
      "2001-03-11,searches,,,0",
      "2001-03-12,searches,,,",
      "2001-03-12,vital_p75,,,",
    ]);
    assert.equal(exported.rows, 5);
  });
});
