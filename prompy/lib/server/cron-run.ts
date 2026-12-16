import "server-only";

import { db } from "@/lib/db";

import { cronRunCounts, cronRunReason, cronRunStatus, type CronRunTotals, type CronTrigger } from "@/lib/cron-run";

/**
 * Records each run of a background job (issue #51) so the admin website can show when
 * the daily cron ran and what it did. Logging must never break the job it describes:
 * every call here catches its own failure, writes one plain line to the server log, and
 * lets the run carry on. Errors are stored as a short reason, never the error's text.
 */
const warn = (what: string, error: unknown) => console.warn(`[cron-run] ${what}: ${error instanceof Error ? error.name : "unknown"}`);

/** Starts a run; returns its id, or null when it could not be recorded. */
export async function startCronRun(job: string, trigger: CronTrigger): Promise<string | null> {
  try {
    const rows = await db.$queryRaw<{ id: string }[]>`SELECT "prompy_cron_run_start"(${job}, ${trigger})::text AS "id"`;
    return rows[0]?.id ?? null;
  } catch (error) {
    warn("could not record the start", error);
    return null;
  }
}

/** Finishes a run: the status follows the totals, counts are whole numbers only. A thrown error stores a short reason. */
export async function finishCronRun(runId: string | null, totals: CronRunTotals | null, error?: unknown, extra: Record<string, number> = {}): Promise<void> {
  if (!runId) return;
  const failed = error !== undefined;
  const status = failed || !totals ? "failed" : cronRunStatus(totals);
  const counts = JSON.stringify({ ...(totals ? cronRunCounts(totals) : {}), ...cronRunCounts(extra) });
  try {
    await db.$executeRaw`SELECT "prompy_cron_run_finish"(${runId}::uuid, ${status}, ${counts}::jsonb, ${failed ? cronRunReason(error) : null})`;
  } catch (cause) {
    warn("could not record the finish", cause);
  }
}

/** Deletes runs older than the retention period. Never throws; returns how many were removed. */
export async function pruneCronRuns(days: number): Promise<number> {
  try {
    const rows = await db.$queryRaw<{ n: number }[]>`SELECT "prompy_cron_run_prune"(${days}::integer) AS "n"`;
    return Number(rows[0]?.n ?? 0);
  } catch (error) {
    warn("could not prune", error);
    return 0;
  }
}
