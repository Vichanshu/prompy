import "server-only";
import { db } from "@/lib/db";
import { Prisma } from "@/lib/generated/prisma/client";
import {
  COPIER_WEIGHT,
  MAX_RANKED,
  MIN_SCORE,
  MIN_VIEWER_DAYS,
  PERIODS,
  PERIOD_DAYS,
  SPARK_DAYS,
  STAR_WEIGHT,
  previousRankFor,
  type Period,
  type Previous,
} from "@/lib/trending/rules";
import { countableStar, publicPrompt } from "./eligibility";

/**
 * Rebuilds the Trending chart (issue #127). Called by the nightly job after the daily analytics
 * totals exist, never by a request from a person. For each period: score every public prompt
 * (3 x new stars + 1 x people who copied it), keep the top MAX_RANKED that pass the gate, and swap
 * the stored rows in one transaction, so a failed build leaves the old chart in place.
 */

type Scored = { id: string; stars: number; copiers: number; viewers: number };

const dayText = (date: Date) => date.toISOString().slice(0, 10);

async function score(tx: Prisma.TransactionClient, period: Period, showSamples: boolean): Promise<Scored[]> {
  const days = PERIOD_DAYS[period];
  return tx.$queryRaw<Scored[]>`
    WITH st AS (
      SELECT s."prompt_id", count(*)::int AS "stars"
        FROM "star" s
        JOIN "user" u ON u."id" = s."user_id"
        JOIN "prompt" p ON p."id" = s."prompt_id"
       WHERE s."created_at" > now() - make_interval(days => ${days}::int) AND ${countableStar}
       GROUP BY s."prompt_id"),
    an AS (
      SELECT d."label" AS "pid",
             coalesce(sum(d."total") FILTER (WHERE d."metric" = 'prompt_viewers'), 0)::int AS "viewers",
             coalesce(sum(d."total") FILTER (WHERE d."metric" = 'prompt_viewers_copied'), 0)::int AS "copiers"
        FROM "analytics_daily" d
       WHERE d."dimension" = 'prompt' AND d."metric" IN ('prompt_viewers', 'prompt_viewers_copied')
         AND d."day" >= (now() AT TIME ZONE 'UTC')::date - ${days}::int
       GROUP BY d."label")
    SELECT p."id"::text AS "id", coalesce(st."stars", 0) AS "stars", coalesce(an."copiers", 0) AS "copiers",
           coalesce(an."viewers", 0) AS "viewers"
      FROM "prompt" p
      LEFT JOIN st ON st."prompt_id" = p."id"
      LEFT JOIN an ON an."pid" = p."id"::text
     WHERE ${publicPrompt(showSamples)}
       AND ${STAR_WEIGHT}::int * coalesce(st."stars", 0) + ${COPIER_WEIGHT}::int * coalesce(an."copiers", 0) >= ${MIN_SCORE}::int
       AND coalesce(an."viewers", 0) >= ${MIN_VIEWER_DAYS[period]}::int
     ORDER BY ${STAR_WEIGHT}::int * coalesce(st."stars", 0) + ${COPIER_WEIGHT}::int * coalesce(an."copiers", 0) DESC,
              p."star_count" DESC, p."published_at" DESC, p."id"
     LIMIT ${MAX_RANKED}::int`;
}

/** Stars per UTC day for the last SPARK_DAYS days, oldest first, for the given prompts. */
async function sparklines(tx: Prisma.TransactionClient, ids: string[], today: string): Promise<Map<string, number[]>> {
  const out = new Map<string, number[]>(ids.map((id) => [id, new Array<number>(SPARK_DAYS).fill(0)]));
  if (!ids.length) return out;
  const rows = await tx.$queryRaw<{ id: string; day: string; n: number }[]>`
    SELECT s."prompt_id"::text AS "id", to_char((s."created_at" AT TIME ZONE 'UTC')::date, 'YYYY-MM-DD') AS "day", count(*)::int AS "n"
      FROM "star" s
      JOIN "user" u ON u."id" = s."user_id"
      JOIN "prompt" p ON p."id" = s."prompt_id"
     WHERE s."prompt_id" = ANY(${ids}::uuid[])
       AND (s."created_at" AT TIME ZONE 'UTC')::date > ${today}::date - ${SPARK_DAYS}::int AND ${countableStar}
     GROUP BY 1, 2`;
  const end = Date.parse(`${today}T00:00:00Z`);
  for (const row of rows) {
    const back = Math.round((end - Date.parse(`${row.day}T00:00:00Z`)) / 86_400_000);
    const line = out.get(row.id);
    if (line && back >= 0 && back < SPARK_DAYS) line[SPARK_DAYS - 1 - back] = row.n;
  }
  return out;
}

async function rebuild(period: Period, showSamples: boolean): Promise<number> {
  return db.$transaction(
    async (tx) => {
      // Two builds of one period (a retry while the first still runs) take turns.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`trending-rank-${period}`}))`;
      const [{ today }] = await tx.$queryRaw<{ today: string }[]>`SELECT to_char((now() AT TIME ZONE 'UTC')::date, 'YYYY-MM-DD') AS "today"`;
      const scored = await score(tx, period, showSamples);
      const lines = await sparklines(tx, scored.map((row) => row.id), today);
      const old = new Map<string, Previous>(
        (await tx.trendingRank.findMany({ where: { period } })).map((row) => [
          row.promptId,
          { promptId: row.promptId, rank: row.rank, prevRank: row.prevRank, computedOn: dayText(row.computedOn) },
        ]),
      );
      await tx.trendingRank.deleteMany({ where: { period } });
      await tx.trendingRank.createMany({
        data: scored.map((row, index) => ({
          period,
          promptId: row.id,
          rank: index + 1,
          prevRank: previousRankFor(old.get(row.id), today),
          score: STAR_WEIGHT * row.stars + COPIER_WEIGHT * row.copiers,
          stars: row.stars,
          copiers: row.copiers,
          viewers: row.viewers,
          spark: lines.get(row.id) ?? [],
          computedOn: new Date(`${today}T00:00:00Z`),
        })),
      });
      return scored.length;
    },
    { timeout: 20_000, maxWait: 5_000 },
  );
}

/** Rebuilds every period. Returns how many prompts each chart holds. */
export async function refreshTrending(showSamples: boolean): Promise<Record<Period, number>> {
  const counts = {} as Record<Period, number>;
  for (const period of PERIODS) counts[period] = await rebuild(period, showSamples);
  return counts;
}
