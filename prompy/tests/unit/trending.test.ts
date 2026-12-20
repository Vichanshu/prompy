import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { trendingHref } from "@/lib/trending/href";
import {
  MAX_RANKED,
  MIN_VIEWER_DAYS,
  PAGE_SIZE,
  isRanked,
  movementOf,
  movementText,
  parsePage,
  parsePeriod,
  previousRankFor,
  scoreOf,
  sparkEnd,
  sparkPoints,
} from "@/lib/trending/rules";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (path: string) => readFileSync(`${root}${path}`, "utf8");

describe("the trending score", () => {
  it("counts a star three times and a copier once", () => {
    assert.equal(scoreOf(0, 0), 0);
    assert.equal(scoreOf(1, 0), 3);
    assert.equal(scoreOf(0, 1), 1);
    assert.equal(scoreOf(4, 5), 17);
  });

  it("ranks prompts with enough score; the viewer gate is off for now", () => {
    assert.deepEqual(MIN_VIEWER_DAYS, { week: 0, month: 0 });
    assert.ok(isRanked("week", { stars: 1, copiers: 0, viewers: 0 }), "no views needed");
    assert.ok(isRanked("month", { stars: 1, copiers: 0, viewers: 0 }));
    assert.ok(!isRanked("week", { stars: 0, copiers: 2, viewers: 100 }), "score 2 is below the gate");
    assert.ok(isRanked("week", { stars: 0, copiers: 3, viewers: 100 }), "copies alone can pass");
  });
});

describe("periods and pages from the address", () => {
  it("falls back to this week", () => {
    assert.equal(parsePeriod("month"), "month");
    assert.equal(parsePeriod("week"), "week");
    for (const bad of [undefined, "", "year", "MONTH", ["month"], 3]) assert.equal(parsePeriod(bad), "week");
  });

  it("accepts only a page inside the chart", () => {
    const last = Math.ceil(MAX_RANKED / PAGE_SIZE);
    assert.equal(parsePage("1"), 1);
    assert.equal(parsePage("3"), 3);
    assert.equal(parsePage(String(last)), last);
    for (const bad of [undefined, "0", "-1", "1.5", "abc", String(last + 1), "99999", "02x", ["2"]]) {
      if (Array.isArray(bad)) assert.equal(parsePage(bad), 2);
      else assert.equal(parsePage(bad), 1, String(bad));
    }
  });

  it("writes one address per view", () => {
    assert.equal(trendingHref(), "/trending");
    assert.equal(trendingHref({ period: "week" }), "/trending");
    assert.equal(trendingHref({ period: "month" }), "/trending?period=month");
    assert.equal(trendingHref({ period: "month", hub: "coding", page: 2 }), "/trending?period=month&hub=coding&page=2");
    assert.equal(trendingHref({ page: 1 }), "/trending");
    assert.equal(trendingHref({ hub: "a b&c" }), "/trending?hub=a+b%26c", "a hub is always encoded");
  });
});

describe("movement", () => {
  it("compares with the earlier rank", () => {
    assert.deepEqual(movementOf(3, null), { kind: "new" });
    assert.deepEqual(movementOf(3, 3), { kind: "same" });
    assert.deepEqual(movementOf(2, 5), { kind: "up", by: 3 });
    assert.deepEqual(movementOf(6, 5), { kind: "down", by: 1 });
  });

  it("says the same in words", () => {
    assert.equal(movementText({ kind: "up", by: 1 }), "Up 1 place");
    assert.equal(movementText({ kind: "up", by: 3 }), "Up 3 places");
    assert.equal(movementText({ kind: "down", by: 2 }), "Down 2 places");
    assert.equal(movementText({ kind: "new" }), "New in the chart");
    assert.equal(movementText({ kind: "same" }), "No change");
  });

  it("keeps the first comparison of a day when the job runs twice", () => {
    const old = (rank: number, prevRank: number | null, computedOn: string) => ({ promptId: "p", rank, prevRank, computedOn });
    assert.equal(previousRankFor(undefined, "2026-12-24"), null, "not ranked before");
    assert.equal(previousRankFor(old(4, 9, "2026-12-23"), "2026-12-24"), 4, "a new day compares with the chart as it stood");
    assert.equal(previousRankFor(old(3, 4, "2026-12-24"), "2026-12-24"), 4, "a rerun keeps the morning's comparison");
    assert.equal(previousRankFor(old(3, null, "2026-12-24"), "2026-12-24"), null, "new stays new on a rerun");
  });
});

describe("the pulse line", () => {
  it("draws nothing for fewer than two points", () => {
    assert.equal(sparkPoints([], 100, 30), "");
    assert.equal(sparkPoints([4], 100, 30), "");
  });

  it("puts the largest value at the top and spreads points across the width", () => {
    const points = sparkPoints([0, 5, 10], 100, 30, 0).split(" ").map((point) => point.split(",").map(Number));
    assert.deepEqual(points, [[0, 30], [50, 15], [100, 0]]);
  });

  it("stays inside the box when every day is zero", () => {
    const points = sparkPoints(new Array(14).fill(0), 112, 34).split(" ");
    assert.equal(points.length, 14);
    assert.ok(points.every((point) => Number(point.split(",")[1]) <= 34));
  });

  it("finds the last point", () => {
    assert.deepEqual(sparkEnd([0, 5, 10], 100, 30, 0), { x: 100, y: 0 });
  });
});

describe("what the trending code touches", () => {
  it("keeps prompt text out of the chart queries", () => {
    for (const file of ["lib/server/trending/read.ts", "lib/server/trending/hot.ts", "lib/server/trending/refresh.ts", "lib/server/trending/eligibility.ts"]) {
      assert.ok(!/prompt_revision_body|prompt_variant_body|promptRevisionBody|promptVariantBody/.test(read(file)), `${file} reads prompt text`);
    }
  });

  it("applies the public listing rule when reading the chart and Hot", () => {
    const readFile = read("lib/server/trending/read.ts");
    assert.ok(readFile.includes("publicPrompt(samplesShown())"), "the chart is re-checked at read time");
    assert.ok(readFile.includes("listPublicCardsByIds"), "cards come through the public listing");
    const hot = read("lib/server/trending/hot.ts");
    assert.ok(hot.includes("publicPrompt(showSamples)") && hot.includes("listPublicCardsByIds"), "Hot is re-checked too");
    assert.ok(read("lib/server/trending/refresh.ts").includes("publicPrompt(showSamples)"), "the build only ranks public prompts");
  });

  it("is a sign-in exception only for its own job route", () => {
    const proxy = read("proxy.ts");
    assert.ok(proxy.includes('"/api/internal/trending"'));
    assert.ok(!/"\/trending"/.test(proxy), "the page itself stays behind sign-in");
  });

  it("is scheduled after the analytics job and checks the secret", () => {
    const vercel = JSON.parse(read("vercel.json")) as { crons: { path: string; schedule: string }[] };
    const trending = vercel.crons.find((cron) => cron.path === "/api/internal/trending");
    const analytics = vercel.crons.find((cron) => cron.path === "/api/internal/analytics-daily");
    assert.ok(trending && analytics);
    const minutes = (cron: string) => Number(cron.split(" ")[1]) * 60 + Number(cron.split(" ")[0]);
    assert.ok(minutes(trending.schedule) > minutes(analytics.schedule), "after the daily totals exist");
    const route = read("app/api/internal/trending/route.ts");
    assert.ok(route.includes("bearerMatches") && route.includes("Not found"));
  });
});

describe("the nightly rebuild's database calls", () => {
  it("takes its lock with $executeRaw: the driver cannot read the void result of $queryRaw", () => {
    const refresh = read("lib/server/trending/refresh.ts");
    assert.match(refresh, /\$executeRaw`SELECT pg_advisory_xact_lock/);
    assert.doesNotMatch(refresh, /\$queryRaw`SELECT pg_advisory_xact_lock/);
  });

  it("counts the copier window in whole days, like the star window", () => {
    assert.match(read("lib/server/trending/refresh.ts"), /d\."day" >= \(now\(\) AT TIME ZONE 'UTC'\)::date - /);
  });
});

