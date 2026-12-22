import "server-only";
import { db } from "@/lib/db";
import { DEFAULT_SETTINGS, resolveSettings, type SettingValues } from "@/lib/settings/definitions";
import { logServerError } from "./log";

/**
 * The live platform settings (issue #136), read from the `platform_setting`
 * table. An admin's change reaches every server within CACHE_MS, so a page that
 * reads a limit never waits on the database more than once a minute, and a
 * database error falls back to the last values seen (or the built-in defaults)
 * instead of failing the request that asked for a limit.
 */
const CACHE_MS = 60_000;
/** After a failed read, try again soon rather than hammering a database that is down. */
const RETRY_MS = 10_000;

let cached: { values: SettingValues; until: number } | null = null;
let loading: Promise<SettingValues> | null = null;

async function load(): Promise<SettingValues> {
  try {
    const rows = await db.platformSetting.findMany({ select: { key: true, value: true } });
    const values = resolveSettings(rows, process.env);
    cached = { values, until: Date.now() + CACHE_MS };
    return values;
  } catch (error) {
    logServerError("platform settings read failed", error);
    const values = cached?.values ?? resolveSettings([], process.env);
    cached = { values, until: Date.now() + RETRY_MS };
    return values;
  }
}

export async function getSettings(): Promise<SettingValues> {
  if (cached && cached.until > Date.now()) return cached.values;
  // One read at a time: a burst of requests after the cache expires shares it.
  loading ??= load().finally(() => {
    loading = null;
  });
  return loading;
}

/** For tests: forget what was read. */
export function resetSettingsCache(): void {
  cached = null;
  loading = null;
}

export { DEFAULT_SETTINGS };
