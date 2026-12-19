import { PAYMENT_CHECK_JOB } from "@/lib/cron-run";
import { privateJson } from "@/lib/server/api";
import { finishCronRun, startCronRun } from "@/lib/server/cron-run";
import { serverEnv } from "@/lib/server/env";
import { bearerMatches } from "@/lib/server/search/route-auth";
import { settleAllTopUps } from "@/lib/server/wallet/settle";

/**
 * GET: Vercel Cron, once a day, with `Authorization: Bearer <CRON_SECRET>`.
 * Credits paid top-ups whose webhook never arrived. Anything else gets a plain
 * 404. The response holds counts only.
 */
export const maxDuration = 60;

const TIME_BUDGET_MS = 40_000;

export async function GET(request: Request) {
  if (!bearerMatches(request.headers.get("authorization"), serverEnv.cronSecret)) {
    return new Response("Not found", { status: 404 });
  }
  const runId = await startCronRun(PAYMENT_CHECK_JOB, "vercel-cron");
  try {
    const totals = await settleAllTopUps(Date.now() + TIME_BUDGET_MS);
    const { checked, credited, closed, failed, budgetReached } = totals;
    await finishCronRun(runId, { claimed: checked, done: credited, retried: 0, failed, budgetReached }, undefined, { closed });
    return privateJson(totals);
  } catch (error) {
    await finishCronRun(runId, null, error);
    throw error;
  }
}
