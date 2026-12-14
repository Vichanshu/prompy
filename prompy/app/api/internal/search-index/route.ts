import { timingSafeEqual } from "node:crypto";
import { serverEnv } from "@/lib/server/env";
import { privateJson } from "@/lib/server/api";
import { QUERY_CACHE_DAYS } from "@/lib/search/config";
import {
  pruneFinishedJobs,
  runSearchIndexJobs,
  searchIndexBacklog,
} from "@/lib/server/search/indexer";
import { pruneQueryVectors } from "@/lib/server/search/query-vector";
import { pruneRateLimits } from "@/lib/server/search/rate-limit";

/**
 * GET /api/internal/search-index, called by Vercel Cron once a day with
 * `Authorization: Bearer <CRON_SECRET>`. Embeds queued prompts, retries
 * failed jobs and prunes old cache rows. Anything without the secret gets a
 * plain 404, so the route does not advertise itself.
 */
export const maxDuration = 60;

const BATCH = 64;
const TIME_BUDGET_MS = 45_000;

function authorized(request: Request): boolean {
  const secret = serverEnv.cronSecret;
  if (!secret || secret.length < 32) return false;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function GET(request: Request) {
  if (!authorized(request)) return new Response("Not found", { status: 404 });

  const started = Date.now();
  const totals = { claimed: 0, done: 0, retried: 0, failed: 0, budgetReached: false };
  while (Date.now() - started < TIME_BUDGET_MS) {
    const run = await runSearchIndexJobs(BATCH);
    totals.claimed += run.claimed;
    totals.done += run.done;
    totals.retried += run.retried;
    totals.failed += run.failed;
    totals.budgetReached ||= run.budgetReached;
    if (run.claimed < BATCH || run.budgetReached) break;
  }
  const [jobs, cache, limits] = await Promise.all([
    pruneFinishedJobs(),
    pruneQueryVectors(QUERY_CACHE_DAYS),
    pruneRateLimits(),
  ]);
  return privateJson({ ...totals, backlog: await searchIndexBacklog(), pruned: { jobs, cache, limits } });
}
