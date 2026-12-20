import { TRENDING_JOB } from "@/lib/cron-run";
import { privateJson } from "@/lib/server/api";
import { finishCronRun, startCronRun } from "@/lib/server/cron-run";
import { samplesShown } from "@/lib/server/discovery";
import { serverEnv } from "@/lib/server/env";
import { bearerMatches } from "@/lib/server/search/route-auth";
import { refreshTrending } from "@/lib/server/trending/refresh";

/**
 * GET: Vercel Cron, 02:30 UTC, half an hour after the daily analytics totals are built, with
 * `Authorization: Bearer <CRON_SECRET>`. Rebuilds the Trending chart (issue #127). Anything
 * else gets a plain 404. The response holds counts only. Each period's transaction stops after 15 s
 * (refresh.ts, at most 18 s with the wait), so both periods fit inside the 60 s limit with room for the run log.
 */
export const maxDuration = 60;

export async function GET(request: Request) {
  if (!bearerMatches(request.headers.get("authorization"), serverEnv.cronSecret)) {
    return new Response("Not found", { status: 404 });
  }
  const runId = await startCronRun(TRENDING_JOB, "vercel-cron");
  try {
    const counts = await refreshTrending(samplesShown());
    await finishCronRun(
      runId,
      { claimed: 2, done: 2, retried: 0, failed: 0, budgetReached: false },
      undefined,
      counts,
    );
    return privateJson(counts);
  } catch (error) {
    await finishCronRun(runId, null, error);
    throw error;
  }
}
