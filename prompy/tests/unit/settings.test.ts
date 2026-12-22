import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { LIMITS } from "@/lib/drafts/limits";
import { DEFAULT_PAID_LISTING } from "@/lib/publishing/eligibility";
import { SUBMIT_LIMITS } from "@/lib/publishing/rules";
import { REPORTS_PER_DAY, REPORTS_PER_PROMPT_PER_DAY } from "@/lib/reports/validation";
import { DEFAULT_SETTINGS, resolveSettings, SETTING_KEYS, SETTINGS } from "@/lib/settings/definitions";
import { STAR_CHANGES_PER_MINUTE } from "@/lib/stars/state";

describe("platform settings", () => {
  it("start at the numbers the app shipped with", () => {
    assert.equal(DEFAULT_SETTINGS.submissions_per_day, SUBMIT_LIMITS.perDay);
    assert.equal(DEFAULT_SETTINGS.waiting_in_review, SUBMIT_LIMITS.waiting);
    assert.equal(DEFAULT_SETTINGS.drafts_per_account, LIMITS.draftsPerUser);
    assert.equal(DEFAULT_SETTINGS.paid_min_stars, DEFAULT_PAID_LISTING.minStars);
    assert.equal(DEFAULT_SETTINGS.paid_min_prompts, DEFAULT_PAID_LISTING.minPublished);
    assert.equal(DEFAULT_SETTINGS.reports_per_day, REPORTS_PER_DAY);
    assert.equal(DEFAULT_SETTINGS.reports_per_prompt_per_day, REPORTS_PER_PROMPT_PER_DAY);
    assert.equal(DEFAULT_SETTINGS.star_changes_per_minute, STAR_CHANGES_PER_MINUTE);
  });

  it("match what the migration seeds into the table", () => {
    const sql = readFileSync(new URL("../../prisma/migrations/20261224010000_platform_settings/migration.sql", import.meta.url), "utf8");
    const seeded = [...sql.matchAll(/\('([a-z_]+)',[\s\S]*?,\s*(\d+),\s*(\d+),\s*(\d+),\s*(\d+)\)[,;]/g)].map((m) => ({
      key: m[1], default: Number(m[2]), min: Number(m[3]), max: Number(m[4]),
    }));
    assert.deepEqual(seeded.map((row) => row.key).sort(), [...SETTING_KEYS].sort());
    for (const row of seeded) {
      assert.deepEqual({ default: row.default, min: row.min, max: row.max }, SETTINGS[row.key as keyof typeof SETTINGS], row.key);
    }
  });

  it("keeps every default inside its own range", () => {
    for (const key of SETTING_KEYS) {
      const { default: value, min, max } = SETTINGS[key];
      assert.ok(min >= 0 && min <= value && value <= max, key);
    }
  });
});

describe("resolving settings", () => {
  it("uses an admin's value inside the range", () => {
    const out = resolveSettings([{ key: "submissions_per_day", value: 50 }]);
    assert.equal(out.submissions_per_day, 50);
    assert.equal(out.waiting_in_review, SETTINGS.waiting_in_review.default);
  });

  it("falls back to the default for no value, an unknown key or a value outside the range", () => {
    const out = resolveSettings([
      { key: "submissions_per_day", value: null },
      { key: "waiting_in_review", value: 0 },
      { key: "drafts_per_account", value: 1_000_000 },
      { key: "reports_per_day", value: 2.5 },
      { key: "not_a_setting", value: 7 },
    ]);
    assert.deepEqual(out, DEFAULT_SETTINGS);
  });

  it("lets the environment set the paid thresholds until an admin changes them", () => {
    const env = { PAID_MIN_STARS: "10", PAID_MIN_PROMPTS: "2" };
    assert.deepEqual(
      [resolveSettings([], env).paid_min_stars, resolveSettings([], env).paid_min_prompts],
      [10, 2],
    );
    assert.equal(resolveSettings([{ key: "paid_min_stars", value: 80 }], env).paid_min_stars, 80);
    for (const bad of ["", "-1", "1.5", "many", "9999999"]) {
      assert.equal(resolveSettings([], { PAID_MIN_STARS: bad }).paid_min_stars, SETTINGS.paid_min_stars.default, bad);
    }
  });

  it("does not let the environment touch other settings", () => {
    assert.equal(resolveSettings([], { SUBMISSIONS_PER_DAY: "5" }).submissions_per_day, SETTINGS.submissions_per_day.default);
  });
});

describe("messages that name a limit", () => {
  it("say the number in force", async () => {
    const { rateLimitedDayMessage, rateLimitedPromptMessage, REPORT_MESSAGES } = await import("@/lib/reports/validation");
    assert.match(rateLimitedDayMessage(25), /limit of 25 reports/);
    assert.match(rateLimitedPromptMessage(1), /limit of 1 report for/);
    assert.match(rateLimitedPromptMessage(4), /limit of 4 reports for/);
    assert.equal(REPORT_MESSAGES.rateLimitedDay, rateLimitedDayMessage(REPORTS_PER_DAY));
  });
});
