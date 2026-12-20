/**
 * Rules for the Jobs page (issue #51): the missed-run badge, the run states, the counts
 * wording and the page filters. Pure, so tests need no database. The 26-hour limit is the
 * daily schedules (00:30 to 02:30 UTC) plus two hours of slack.
 */
export const MISSED_AFTER_HOURS = 26;
export const RUN_STATES = ["ok", "partial", "failed", "running", "did_not_finish"] as const;
export const TRIGGERS = ["vercel-cron", "admin", "script"] as const;
export const JOB_PAGE_SIZE = 50;
export const JOB_NAMES = ["search-index", "payment-check", "analytics-daily", "trending"] as const;

export type MissedState = { state: "none" | "ok" | "missed"; since: Date | null };

/**
 * Whether the daily scheduled run is overdue. Only scheduled (`vercel-cron`) runs that
 * finished (`ok` or `partial`) count, so a manual "run now" cannot hide a broken schedule.
 * With no scheduled run recorded yet the state is neutral ("none"), not an alarm.
 */
export function missedState(lastScheduledFinished: Date | null, firstScheduled: Date | null, now: Date): MissedState {
  if (!firstScheduled && !lastScheduledFinished) return { state: "none", since: null };
  const reference = lastScheduledFinished ?? firstScheduled!;
  const hours = (now.getTime() - reference.getTime()) / 3_600_000;
  return { state: hours > MISSED_AFTER_HOURS ? "missed" : "ok", since: reference };
}

export const STATE_LABEL: Record<(typeof RUN_STATES)[number], string> = {
  ok: "Finished",
  partial: "Finished, with limits or failures",
  failed: "Failed",
  running: "Running",
  did_not_finish: "Did not finish",
};
export const TRIGGER_LABEL: Record<(typeof TRIGGERS)[number], string> = { "vercel-cron": "Scheduled", admin: "Run now (admin)", script: "Script" };

const LABELS: Record<string, string> = {
  claimed: "picked up", done: "done", retried: "to retry", failed: "gave up", budgetReached: "budget reached", pending: "still waiting", closed: "unpaid top-ups removed",
  prunedJobs: "old jobs removed", prunedLog: "log rows removed", prunedCache: "cached queries removed", prunedLimits: "counters removed", prunedSignIns: "old sign-in records removed", prunedRuns: "old runs removed",
  week: "prompts in the weekly chart", month: "prompts in the monthly chart",
  prunedEvents: "old analytics events removed", prunedMemberDays: "old activity days removed", prunedSalts: "old analytics keys removed",
};

/** Counts as readable lines. Only whole numbers and flags are shown, with a fixed wording for known keys. */
export function countLines(counts: unknown): string[] {
  if (typeof counts !== "object" || counts === null || Array.isArray(counts)) return [];
  const lines: string[] = [];
  for (const [key, value] of Object.entries(counts as Record<string, unknown>).slice(0, 30)) {
    const label = Object.hasOwn(LABELS, key) ? LABELS[key] : key.replace(/([A-Z])/g, " $1").toLowerCase();
    if (typeof value === "number" && Number.isFinite(value)) lines.push(`${value} ${label}`);
    else if (value === true) lines.push(label);
  }
  return lines;
}

type Params = Record<string, string | string[] | undefined>;
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);
const oneOf = <T extends string>(list: readonly T[], value: string | undefined): T | null => (value && (list as readonly string[]).includes(value) ? (value as T) : null);
const day = (text: string | undefined): Date | null => {
  if (!text || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const date = new Date(`${text}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== text ? null : date;
};

export type JobFilters = { job: (typeof JOB_NAMES)[number] | null; trigger: (typeof TRIGGERS)[number] | null; state: (typeof RUN_STATES)[number] | null; from: Date | null; to: Date | null; fromText: string; toText: string; offset: number };

export function parseJobFilters(params: Params): JobFilters {
  const from = day(first(params.from));
  const to = day(first(params.to));
  const offset = Number(first(params.offset));
  return {
    job: oneOf(JOB_NAMES, first(params.job)), trigger: oneOf(TRIGGERS, first(params.trigger)), state: oneOf(RUN_STATES, first(params.state)),
    from, to, fromText: from ? first(params.from)! : "", toText: to ? first(params.to)! : "",
    offset: Number.isInteger(offset) && offset >= 0 && offset <= 100_000 ? offset : 0,
  };
}

export function jobQuery(filters: Omit<JobFilters, "offset" | "from" | "to">, offset = 0): string {
  const query = new URLSearchParams();
  for (const [key, value] of [["job", filters.job], ["trigger", filters.trigger], ["state", filters.state], ["from", filters.fromText], ["to", filters.toText]] as const) if (value) query.set(key, value);
  if (offset > 0) query.set("offset", String(offset));
  const text = query.toString();
  return text ? `?${text}` : "";
}

/** True only for a canonical 8-4-4-4-12 hex id, so a malformed address is a 404 and never reaches the database cast. */
export const isRunId = (value: string): boolean => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
