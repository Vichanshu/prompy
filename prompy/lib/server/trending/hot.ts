import "server-only";
import { unstable_cache } from "next/cache";
import { db } from "@/lib/db";
import type { PromptCardData } from "@/lib/discovery/types";
import { listPublicCardsByIds, samplesShown } from "@/lib/server/discovery";
import { HOT_CACHE_SECONDS, HOT_CANDIDATES, HOT_HOURS, HOT_MIN_STARS, HOT_SHOWN, HOT_SKIP_TOP } from "@/lib/trending/rules";
import { countableStar, publicPrompt } from "./eligibility";

/** The ids at the top of the weekly chart, which Hot right now leaves out so the two never repeat. */
async function weeklyTop(showSamples: boolean): Promise<string[]> {
  const rows = await db.$queryRaw<{ id: string }[]>`
    SELECT p."id"::text AS "id" FROM "trending_rank" t JOIN "prompt" p ON p."id" = t."prompt_id"
     WHERE t."period" = 'week' AND ${publicPrompt(showSamples)}
     ORDER BY t."rank" LIMIT ${HOT_SKIP_TOP}::int`;
  return rows.map((row) => row.id);
}

type HotRow = { id: string; stars48: number; stars24: number };

const hotCandidates = unstable_cache(
  async (showSamples: boolean) =>
    db.$queryRaw<HotRow[]>`
      SELECT p."id"::text AS "id", count(*)::int AS "stars48",
             (count(*) FILTER (WHERE s."created_at" > now() - interval '24 hours'))::int AS "stars24"
        FROM "star" s
        JOIN "user" u ON u."id" = s."user_id"
        JOIN "prompt" p ON p."id" = s."prompt_id"
       WHERE s."created_at" > now() - make_interval(hours => ${HOT_HOURS}::int)
         AND ${countableStar} AND ${publicPrompt(showSamples)}
       GROUP BY p."id"
      HAVING count(*) >= ${HOT_MIN_STARS}::int
       ORDER BY "stars48" DESC, "stars24" DESC, max(p."published_at") DESC, p."id"
       LIMIT ${HOT_CANDIDATES}::int`,
  ["trending-hot"],
  { revalidate: HOT_CACHE_SECONDS },
);

export type HotEntry = { stars48: number; card: PromptCardData };

/**
 * Hot right now: the prompts that gained the most stars in the last 48 hours. The ranking is cached
 * for an hour and holds ids and counts only; the cards are read fresh and re-checked, so a takedown
 * shows at once.
 */
export async function readHot(): Promise<HotEntry[]> {
  const showSamples = samplesShown();
  const [candidates, skip] = await Promise.all([hotCandidates(showSamples), weeklyTop(showSamples)]);
  const left = candidates.filter((row) => !skip.includes(row.id));
  // Check every remaining candidate first, so one taken down since the cache was filled does not
  // leave the row a card short while others qualify.
  const cards = new Map((await listPublicCardsByIds(left.map((row) => row.id))).map((card) => [card.id, card]));
  return left
    .flatMap((row) => {
      const card = cards.get(row.id);
      return card ? [{ stars48: row.stars48, card }] : [];
    })
    .slice(0, HOT_SHOWN);
}
