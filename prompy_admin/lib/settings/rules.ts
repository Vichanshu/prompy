/**
 * Platform settings form, and plain messages for the errors the database raises
 * (named in migration 20261224010000_platform_settings). Pure, so it is tested
 * without a database. The database repeats every rule; this gives early answers.
 */
import { z } from "zod";

const SETTING_KEY = /^[a-z][a-z0-9_]{2,59}$/;

export const settingSchema = z.strictObject({
  key: z.string().regex(SETTING_KEY),
  /** A whole number, or empty to put the setting back to its built-in default. */
  value: z.string().trim().regex(/^\d{0,7}$/),
  expected: z.iso.datetime(),
});

export const SETTING_ERRORS = {
  setting_changed: "Someone else changed this setting since you opened it. The page has been reloaded, so check it and try again.",
  setting_not_found: "That setting does not exist.",
  setting_range: "That number is outside the allowed range for this setting.",
  setting_not_admin: "Only an admin can change settings.",
} as const;
export type SettingErrorKey = keyof typeof SETTING_ERRORS;

const CODES: [string, SettingErrorKey][] = [
  ["prompy_setting_changed", "setting_changed"],
  ["prompy_setting_not_found", "setting_not_found"],
  ["prompy_setting_range", "setting_range"],
  ["platform_setting_value_range", "setting_range"],
  ["prompy_admin_not_admin", "setting_not_admin"],
];

export function settingErrorKey(error: unknown): SettingErrorKey | null {
  const text = error instanceof Error ? error.message : String(error);
  for (const [code, key] of CODES) if (text.includes(code)) return key;
  return null;
}

export const SETTING_NOTICES = {
  setting_saved: "Saved. The app picks it up within a minute.",
  setting_reset: "Put back to the built-in default. The app picks it up within a minute.",
  setting_unchanged: "Nothing changed.",
} as const;

/** The number to store: null for "use the default", else a whole number. */
export function parseSettingValue(raw: string): number | null {
  return raw === "" ? null : Number(raw);
}
