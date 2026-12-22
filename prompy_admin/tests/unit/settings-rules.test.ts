import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parseSettingValue, SETTING_ERRORS, settingErrorKey, settingSchema } from "@/lib/settings/rules";

const base = { key: "submissions_per_day", value: "25", expected: "2026-12-22T10:00:00.000Z" };

describe("setting form", () => {
  it("accepts a whole number, or empty to reset", () => {
    assert.ok(settingSchema.safeParse(base).success);
    assert.ok(settingSchema.safeParse({ ...base, value: "" }).success);
    assert.ok(settingSchema.safeParse({ ...base, value: " 7 " }).success);
  });
  it("refuses anything else", () => {
    for (const value of ["-1", "1.5", "ten", "1e3", "12345678"]) assert.equal(settingSchema.safeParse({ ...base, value }).success, false, value);
    for (const key of ["", "A", "x", "a b", "a;drop"]) assert.equal(settingSchema.safeParse({ ...base, key }).success, false, key);
    assert.equal(settingSchema.safeParse({ ...base, expected: "yesterday" }).success, false);
    assert.equal(settingSchema.safeParse({ ...base, extra: "x" }).success, false);
  });
  it("turns the field into a number or null", () => {
    assert.equal(parseSettingValue(""), null);
    assert.equal(parseSettingValue("25"), 25);
    assert.equal(parseSettingValue("0"), 0);
  });
});

describe("setting errors", () => {
  it("maps the database's names to fixed keys", () => {
    assert.equal(settingErrorKey(new Error("prompy_setting_changed")), "setting_changed");
    assert.equal(settingErrorKey(new Error("prompy_setting_range")), "setting_range");
    assert.equal(settingErrorKey(new Error('violates check constraint "platform_setting_value_range"')), "setting_range");
    assert.equal(settingErrorKey(new Error("prompy_setting_not_found")), "setting_not_found");
    assert.equal(settingErrorKey(new Error("prompy_admin_not_admin")), "setting_not_admin");
    assert.equal(settingErrorKey(new Error("something else")), null);
  });
  it("has a message for every key", () => {
    for (const message of Object.values(SETTING_ERRORS)) assert.ok(message.length > 10);
  });
});
