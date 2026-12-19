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

/** Longest the start write may hold the job up. The host stops the function at 60 seconds, so logging gets a few. */
export const START_TIMEOUT_MS = 5000;

/** Starts a run; returns its id, or null when it could not be recorded (including when the write took too long). */
export async function startCronRun(job: string, trigger: CronTrigger): Promise<string | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const write = db.$queryRaw<{ id: string }[]>`SELECT "prompy_cron_run_start"(${job}, ${trigger})::text AS "id"`;
    write.catch(() => undefined); // if the timer wins, a late failure must not become an unhandled rejection
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("timeout")), START_TIMEOUT_MS);
    });
    const rows = await Promise.race([write, timeout]);
    return rows[0]?.id ?? null;
  } catch (error) {
    warn("could not record the start", error);
    return null;
  } finally {
    clearTimeout(timer);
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

/**
 * Deletes staff sign-in records older than the retention period (the admin website's
 * admin_auth_event). Nothing else called this before, so they were kept forever. Never throws;
 * returns how many were removed.
 */
export async function pruneAdminAuthEvents(days: number): Promise<number> {
  try {
    const rows = await db.$queryRaw<{ n: number }[]>`SELECT "prompy_admin_purge_auth_events"(${days}::integer) AS "n"`;
    return Number(rows[0]?.n ?? 0);
  } catch (error) {
    warn("could not purge sign-in records", error);
    return 0;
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
