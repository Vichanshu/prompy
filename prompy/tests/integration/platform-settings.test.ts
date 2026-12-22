// Needs a database migrated through 20261224010000_platform_settings. Changes a few settings and puts
// every one back. Proves that a value an admin stores is the one the app enforces, and that a change
// is seen once the one-minute cache is refreshed (the test forgets the cache instead of waiting).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ quiet: true });

const { db } = await import("@/lib/db");
const { getSettings, resetSettingsCache } = await import("@/lib/server/settings");
const { DEFAULT_SETTINGS } = await import("@/lib/settings/definitions");
const { readPaidEligibility } = await import("@/lib/server/paid-eligibility");
const { createDraft } = await import("@/lib/server/drafts");
const { parseDraft } = await import("@/lib/drafts/validation");
const { setTestSetting } = await import("../support/settings");

const run = randomUUID().slice(0, 8);
const owner = `ps-owner-${run}`;
const undo: Array<() => Promise<void>> = [];

before(async () => {
  await db.user.create({ data: { id: owner, name: owner, email: `${owner}@settings-test.invalid`, emailVerified: true } });
});
after(async () => {
  for (const restore of undo.reverse()) await restore();
  await db.prompt.deleteMany({ where: { ownerId: owner } });
  await db.user.deleteMany({ where: { id: owner } });
  await db.$disconnect();
});

describe("platform settings", () => {
  it("seeds every setting at its built-in default", async () => {
    // Whatever an admin has set on this database, the test starts from the built-in defaults and puts it back.
    for (const key of Object.keys(DEFAULT_SETTINGS)) undo.push(await setTestSetting(db, key, null));
    const rows = await db.platformSetting.findMany();
    assert.equal(rows.length, Object.keys(DEFAULT_SETTINGS).length);
    for (const row of rows) assert.equal(row.defaultValue, DEFAULT_SETTINGS[row.key as keyof typeof DEFAULT_SETTINGS], row.key);
    assert.deepEqual(await getSettings(), DEFAULT_SETTINGS);
  });

  it("reads a stored value, keeps it for the cache period, and sees a change after a refresh", async () => {
    undo.push(await setTestSetting(db, "submissions_per_day", 7));
    assert.equal((await getSettings()).submissions_per_day, 7);
    // Changed behind the cache's back: not seen until the cache expires.
    await db.$executeRaw`UPDATE "platform_setting" SET "value" = 9 WHERE "key" = 'submissions_per_day'`;
    assert.equal((await getSettings()).submissions_per_day, 7);
    resetSettingsCache();
    assert.equal((await getSettings()).submissions_per_day, 9);
  });

  it("makes the paid-listing rule use the stored thresholds", async () => {
    undo.push(await setTestSetting(db, "paid_min_stars", 7), await setTestSetting(db, "paid_min_prompts", 3));
    const eligibility = await readPaidEligibility(owner);
    assert.equal(eligibility.minStars, 7);
    assert.equal(eligibility.minPublished, 3);
  });

  it("makes the draft quota use the stored value", async () => {
    undo.push(await setTestSetting(db, "drafts_per_account", 5));
    const parsed = parseDraft({ title: `Quota ${run}` });
    assert.ok(parsed.ok);
    for (let i = 0; i < 5; i += 1) await createDraft(owner, parsed.values);
    await assert.rejects(createDraft(owner, parsed.values), (error: { status?: number; message?: string }) => error.status === 409 && /up to 5 drafts/.test(error.message ?? ""));
    // Raising it lets the next one through.
    undo.push(await setTestSetting(db, "drafts_per_account", 6));
    await createDraft(owner, parsed.values);
  });

  it("refuses a value outside the allowed range, whoever writes it", async () => {
    await assert.rejects(db.$executeRaw`UPDATE "platform_setting" SET "value" = 0 WHERE "key" = 'submissions_per_day'`);
    await assert.rejects(db.$executeRaw`UPDATE "platform_setting" SET "value" = 100000 WHERE "key" = 'waiting_in_review'`);
  });
});
