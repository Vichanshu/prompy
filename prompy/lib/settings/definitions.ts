/**
 * The platform settings an admin can change (issue #136): each one's built-in
 * default and allowed range. Pure, so it is unit tested without a database.
 *
 * The same numbers are seeded into the `platform_setting` table by migration
 * 20261224010000_platform_settings (tests/unit/settings.test.ts fails if the two
 * differ). The table holds the live value; a setting with no value there, or one
 * outside its range, uses the default here.
 */
export const SETTINGS = {
  submissions_per_day: { default: 20, min: 1, max: 200 },
  waiting_in_review: { default: 10, min: 1, max: 100 },
  drafts_per_account: { default: 100, min: 5, max: 1000 },
  paid_min_stars: { default: 50, min: 0, max: 100_000 },
  paid_min_prompts: { default: 5, min: 0, max: 10_000 },
  reports_per_day: { default: 10, min: 1, max: 100 },
  reports_per_prompt_per_day: { default: 2, min: 1, max: 20 },
  star_changes_per_minute: { default: 60, min: 5, max: 600 },
} as const;

export type SettingKey = keyof typeof SETTINGS;
export type SettingValues = Record<SettingKey, number>;
export const SETTING_KEYS = Object.keys(SETTINGS) as SettingKey[];

/** Environment variables that set a number before an admin has changed it (the paid-listing thresholds shipped this way). */
const ENV_NAMES: Partial<Record<SettingKey, string>> = {
  paid_min_stars: "PAID_MIN_STARS",
  paid_min_prompts: "PAID_MIN_PROMPTS",
};

export const DEFAULT_SETTINGS: SettingValues = Object.fromEntries(
  SETTING_KEYS.map((key) => [key, SETTINGS[key].default]),
) as SettingValues;

const inRange = (key: SettingKey, value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= SETTINGS[key].min && value <= SETTINGS[key].max;

/**
 * What each setting is right now: the admin's value if there is one inside the
 * range, else the environment variable (paid thresholds only), else the default.
 * A bad or unknown row is ignored, never trusted.
 */
export function resolveSettings(
  rows: { key: string; value: number | null }[],
  env: Record<string, string | undefined> = {},
): SettingValues {
  const stored = new Map(rows.map((row) => [row.key, row.value]));
  const out = { ...DEFAULT_SETTINGS };
  for (const key of SETTING_KEYS) {
    const value = stored.get(key);
    if (inRange(key, value)) {
      out[key] = value;
      continue;
    }
    const raw = ENV_NAMES[key] ? env[ENV_NAMES[key]!] : undefined;
    if (raw !== undefined && /^\d{1,6}$/.test(raw.trim()) && inRange(key, Number(raw.trim()))) out[key] = Number(raw.trim());
  }
  return out;
}
