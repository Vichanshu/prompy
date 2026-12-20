/**
 * Pure rules for the cron run log (issue #51): the status a run gets, the counts that are
 * kept, and the short reason stored for a failure. No database and no framework, so it is
 * tested directly. The database repeats the limits (migration 20261216070000_cron_run_log).
 */
export const CRON_TRIGGERS = ["vercel-cron", "admin", "script"] as const;
export type CronTrigger = (typeof CRON_TRIGGERS)[number];
export const CRON_RETENTION_DAYS = 180;
/** How long staff sign-in records (admin_auth_event) are kept: 180 days, the same as the run log. */
export const AUTH_EVENT_RETENTION_DAYS = 180;
export const SEARCH_INDEX_JOB = "search-index";
export const ANALYTICS_DAILY_JOB = "analytics-daily";
export const PAYMENT_CHECK_JOB = "payment-check";
export const TRENDING_JOB = "trending";

export type CronRunTotals = { claimed: number; done: number; retried: number; failed: number; budgetReached: boolean };

/** `failed` is decided by the caller (the run threw). `partial`: the budget ran out or some jobs gave up. Otherwise `ok`. */
export const cronRunStatus = (totals: CronRunTotals): "ok" | "partial" => (totals.budgetReached || totals.failed > 0 ? "partial" : "ok");

/** Whole non-negative numbers and booleans only, with a bounded size; anything else is dropped. */
export function cronRunCounts(values: Record<string, unknown>): Record<string, number | boolean> {
  const out: Record<string, number | boolean> = {};
  for (const [key, value] of Object.entries(values).slice(0, 20)) {
    if (!/^[a-zA-Z][a-zA-Z0-9]{0,29}$/.test(key)) continue;
    if (typeof value === "boolean") out[key] = value;
    else if (typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 1_000_000_000) out[key] = value;
  }
  return out;
}

/** A short, safe reason for a failed run: the error's class name only, never its message (which may hold a token or a URL). */
export function cronRunReason(error: unknown): string {
  const name = error instanceof Error ? error.name : "";
  return /^[A-Za-z][A-Za-z0-9]{0,60}$/.test(name) ? `unexpected ${name}` : "unexpected error";
}
