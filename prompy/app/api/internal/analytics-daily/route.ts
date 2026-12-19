import { ANALYTICS_DAILY_JOB } from "@/lib/cron-run";
import { runDailyAnalytics } from "@/lib/server/analytics/daily";
import { privateJson } from "@/lib/server/api";
import { finishCronRun, startCronRun } from "@/lib/server/cron-run";
import { serverEnv } from "@/lib/server/env";
import { bearerMatches } from "@/lib/server/search/route-auth";

/**
 * GET: Vercel Cron, once a day after midnight UTC, with `Authorization: Bearer
 * <CRON_SECRET>`. Builds the daily analytics totals and deletes old analytics
 * rows, also while collection is off. Anything else gets a plain 404. The
 * response holds counts only.
 */
export const maxDuration = 60;

// No day is started after this. One already started may wait 10 s and run 30 s,
// which still leaves time to prune and record the run.
const TIME_BUDGET_MS = 15_000;

export async function GET(request: Request) {
  if (!bearerMatches(request.headers.get("authorization"), serverEnv.cronSecret)) {
    return new Response("Not found", { status: 404 });
  }
  const runId = await startCronRun(ANALYTICS_DAILY_JOB, "vercel-cron");
  try {
    const { totals, pruned } = await runDailyAnalytics(Date.now() + TIME_BUDGET_MS);
    await finishCronRun(runId, totals, undefined, pruned);
    return privateJson({ ...totals, pruned });
  } catch (error) {
    await finishCronRun(runId, null, error);
    throw error;
  }
}
