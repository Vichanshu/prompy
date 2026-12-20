import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { barWidth, dayText, links, parseSamples, samplesToggle, sectionsFor, share, utcDayStart, waitText, windowStart } from "@/lib/overview/rules";

const NOW = new Date("2026-12-17T10:30:00Z");

describe("sectionsFor", () => {
  it("shows reviewers content and reports only", () => {
    assert.deepEqual(sectionsFor("reviewer"), { content: true, reports: true, users: false, search: false, cron: false, commerce: false });
  });
  it("shows admins and superadmins every section", () => {
    for (const role of ["admin", "superadmin"] as const) assert.deepEqual(sectionsFor(role), { content: true, reports: true, users: true, search: true, cron: true, commerce: true });
  });
});

describe("windows", () => {
  it("counts N UTC days including today", () => {
    assert.equal(dayText(windowStart(NOW, 7)), "2026-12-11");
    assert.equal(dayText(windowStart(NOW, 30)), "2026-11-18");
    assert.equal(dayText(utcDayStart(NOW, 0)), "2026-12-17");
  });
});

describe("share", () => {
  it("rounds to a whole percent and never invents one", () => {
    assert.equal(share(1, 3), "33%");
    assert.equal(share(3, 3), "100%");
    assert.equal(share(0, 5), "0%");
    assert.equal(share(0, 0), "n/a");
    assert.equal(share(Number.NaN, 4), "n/a");
  });
});

describe("waitText", () => {
  it("reads in minutes, hours, then days", () => {
    assert.equal(waitText(null, NOW), "nothing waiting");
    assert.equal(waitText(new Date("2026-12-17T10:00:00Z"), NOW), "30 min");
    assert.equal(waitText(new Date("2026-12-17T04:30:00Z"), NOW), "6 h");
    assert.equal(waitText(new Date("2026-12-14T07:30:00Z"), NOW), "3 days 3 h");
    assert.equal(waitText(new Date("2026-12-18T00:00:00Z"), NOW), "0 min");
  });
});

describe("barWidth", () => {
  it("scales to the largest and keeps a visible sliver for small counts", () => {
    assert.equal(barWidth(0, 10), 0);
    assert.equal(barWidth(10, 10), 100);
    assert.equal(barWidth(1, 1000), 2);
    assert.equal(barWidth(5, 0), 0);
  });
});

describe("links and the samples switch", () => {
  it("links each tile to the list behind it", () => {
    assert.equal(links.users([["ban", "now"]]), "/users?ban=now");
    assert.equal(links.users(), "/users");
    assert.equal(links.newUsers(NOW, 7), "/users?from=2026-12-11");
    assert.equal(links.orders(), "/orders");
    assert.equal(links.orders("paid"), "/orders?status=paid");
    // The paid tile counts payments from the first day of its window, so its list starts at the same day.
    assert.equal(links.orders("paid", dayText(windowStart(NOW, 30))), "/orders?status=paid&paidFrom=2026-11-18");
    assert.equal(links.orders("paid", null, "live"), "/orders?status=paid&env=live");
    assert.equal(links.search("failed"), "/search?tab=jobs&job=failed");
    assert.equal(links.review(), "/review");
  });
  it("hides samples in prompt links unless the switch is on", () => {
    assert.equal(links.prompts("published", false), "/prompts?status=published&seed=no");
    assert.equal(links.prompts("published", true), "/prompts?status=published");
    assert.equal(links.prompts(null, true), "/prompts");
  });
  it("reads only samples=1 as on", () => {
    assert.equal(parseSamples({ samples: "1" }), true);
    assert.equal(parseSamples({ samples: ["1", "0"] }), true);
    assert.equal(parseSamples({ samples: "yes" }), false);
    assert.equal(parseSamples({}), false);
    assert.equal(samplesToggle(false), "/?samples=1");
    assert.equal(samplesToggle(true), "/");
  });
});
