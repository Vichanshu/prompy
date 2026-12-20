import { serverEnv } from "@/lib/server/env";
import { privateJson } from "@/lib/server/api";
import { QUERY_CACHE_DAYS } from "@/lib/search/config";
import {
  pruneEmbedLog,
  pruneFinishedJobs,
  runSearchIndexJobs,
  searchIndexBacklog,
  type IndexRunSource,
} from "@/lib/server/search/indexer";
import { pruneQueryVectors } from "@/lib/server/search/query-vector";
import { pruneRateLimits } from "@/lib/server/rate-limit";
import { bearerMatches } from "@/lib/server/search/route-auth";
import { finishCronRun, pruneAdminAuthEvents, pruneCronRuns, startCronRun } from "@/lib/server/cron-run";
import { AUTH_EVENT_RETENTION_DAYS, CRON_RETENTION_DAYS, SEARCH_INDEX_JOB } from "@/lib/cron-run";

/**
 * /api/internal/search-index runs queued embedding jobs.
 *
 * - GET: Vercel Cron, once a day, with `Authorization: Bearer <CRON_SECRET>`.
 *   Also prunes old jobs, log rows, cached query vectors and counters.
 * - POST: the admin website's "run now" button, with
 *   `Authorization: Bearer <SEARCH_ADMIN_SECRET>`. The admin website queues
 *   work with prompy_search_admin_reindex / _retry_failed first.
 *
 * Each secret works only for its own method and must be at least 32
 * characters. Anything else gets a plain 404, so the route does not
 * advertise itself. Responses hold counts only.
 */
export const maxDuration = 60;

const BATCH = 64;
const TIME_BUDGET_MS = 45_000;
const EMBED_LOG_DAYS = 90;

const authorized = (request: Request, secret: string | undefined) =>
  bearerMatches(request.headers.get("authorization"), secret);

/**
 * Runs batches until the time budget is spent. The deadline is passed into
 * each run, so no provider call outlasts it; jobs not reached are released
 * back to the queue, leaving maxDuration - TIME_BUDGET_MS for cleanup.
 */
async function runJobs(source: IndexRunSource) {
  const deadline = Date.now() + TIME_BUDGET_MS;
  const totals = { claimed: 0, done: 0, retried: 0, failed: 0, budgetReached: false };
  while (Date.now() < deadline) {
    const run = await runSearchIndexJobs(BATCH, source, { deadline });
    totals.claimed += run.claimed;
    totals.done += run.done;
    totals.retried += run.retried;
    totals.failed += run.failed;
    totals.budgetReached ||= run.budgetReached;
    if (run.claimed < BATCH || run.budgetReached) break;
  }
  return totals;
}

export async function GET(request: Request) {
  if (!authorized(request, serverEnv.cronSecret)) return new Response("Not found", { status: 404 });
  // Every run is recorded for the admin website. Recording never fails the run (see cron-run.ts).
  const runId = await startCronRun(SEARCH_INDEX_JOB, "vercel-cron");
  try {
    const totals = await runJobs("cron");
    const [jobs, log, cache, limits] = await Promise.all([
      pruneFinishedJobs(),
      pruneEmbedLog(EMBED_LOG_DAYS),
      pruneQueryVectors(QUERY_CACHE_DAYS),
      pruneRateLimits(),
    ]);
    const runs = await pruneCronRuns(CRON_RETENTION_DAYS);
    const signIns = await pruneAdminAuthEvents(AUTH_EVENT_RETENTION_DAYS);
    const backlog = await searchIndexBacklog();
    await finishCronRun(runId, totals, undefined, { prunedJobs: jobs, prunedLog: log, prunedCache: cache, prunedLimits: limits, prunedRuns: runs, prunedSignIns: signIns, pending: backlog.pending });
    return privateJson({ ...totals, backlog, pruned: { jobs, log, cache, limits } });
  } catch (error) {
    await finishCronRun(runId, null, error);
    throw error;
  }
}

export async function POST(request: Request) {
  if (!authorized(request, serverEnv.searchAdminSecret)) return new Response("Not found", { status: 404 });
  const runId = await startCronRun(SEARCH_INDEX_JOB, "admin");
  try {
    const totals = await runJobs("admin");
    const backlog = await searchIndexBacklog();
    await finishCronRun(runId, totals, undefined, { pending: backlog.pending });
    return privateJson({ ...totals, backlog });
  } catch (error) {
    await finishCronRun(runId, null, error);
    throw error;
  }
}
