/**
 * "Run now": the admin website's server asks the main app to process the embedding
 * queue. Pure rules here (the settings check, the response check and when to run again);
 * the network call is in `lib/server/search-run.ts`. The secret is never part of any
 * message, result or error that leaves the server.
 */
export type RunResult = { claimed: number; done: number; retried: number; failed: number; budgetReached: boolean; pending: number };

const count = (value: unknown): number | null => (typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 1_000_000 ? value : null);

/** Reads the route's answer. Anything that is not the expected counts is refused, never trusted. */
export function parseRunResponse(body: unknown): RunResult | null {
  if (typeof body !== "object" || body === null) return null;
  const value = body as Record<string, unknown>;
  const backlog = typeof value.backlog === "object" && value.backlog !== null ? (value.backlog as Record<string, unknown>) : {};
  const [claimed, done, retried, failed] = [count(value.claimed), count(value.done), count(value.retried), count(value.failed)];
  if (claimed === null || done === null || retried === null || failed === null || typeof value.budgetReached !== "boolean") return null;
  return { claimed, done, retried, failed, budgetReached: value.budgetReached, pending: count(backlog.pending) ?? 0 };
}

/** Run again only while the last run made progress, and not once the daily budget is reached. */
export const shouldRunAgain = (result: RunResult): boolean => result.claimed > 0 && !result.budgetReached;

export type RunSettings = { url: string; secret: string };
export type SettingsCheck = { ok: true; settings: RunSettings } | { ok: false; reason: "not_set" | "bad_secret" | "bad_url" };

/** Both settings are needed: the app's address (https, or http only for localhost) and a secret of at least 32 characters. */
export function checkRunSettings(source: Readonly<Record<string, string | undefined>>): SettingsCheck {
  const secret = source.SEARCH_ADMIN_SECRET?.trim();
  const base = source.PROMPY_APP_URL?.trim();
  if (!secret && !base) return { ok: false, reason: "not_set" };
  if (!secret || secret.length < 32) return { ok: false, reason: "bad_secret" };
  if (!base) return { ok: false, reason: "bad_url" };
  try {
    const parsed = new URL(base);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
    if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && local)) return { ok: false, reason: "bad_url" };
    if (parsed.username || parsed.password) return { ok: false, reason: "bad_url" };
    return { ok: true, settings: { url: `${parsed.origin}/api/internal/search-index`, secret } };
  } catch {
    return { ok: false, reason: "bad_url" };
  }
}

export const SEARCH_ERRORS = {
  search_run_not_set: "Run now is not set up. Ask the site owner to add the two settings for it. Jobs still run after searches and once a day.",
  search_run_failed: "The main app did not accept the request or did not answer in time. Nothing was lost; try again in a minute.",
  search_run_limited: "Run now can be used once a minute. Wait a moment and try again.",
  search_nothing_selected: "Choose what to re-index.",
} as const;
export type SearchErrorKey = keyof typeof SEARCH_ERRORS;

export const SEARCH_NOTICES = {
  reindexed: "Queued for re-indexing. Run now, a search or the daily job will process it.",
  retried: "Failed jobs were given a fresh set of attempts.",
  ran: "Run finished.",
} as const;
