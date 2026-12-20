import "server-only";
import { db } from "@/lib/db";
import { Prisma } from "@/lib/generated/prisma/client";
import type { PromptCardData } from "@/lib/discovery/types";
import { listPublicCardsByIds, samplesShown } from "@/lib/server/discovery";
import { PAGE_SIZE, type Period } from "@/lib/trending/rules";
import { publicPrompt } from "./eligibility";

/** One chart row with the numbers the page shows, and the card to show it with. */
export type TrendingEntry = {
  /** Place in the list being shown (after a hub filter), 1-based. */
  position: number;
  /** Place in the whole period's chart, which is what movement compares. */
  rank: number;
  prevRank: number | null;
  score: number;
  stars: number;
  copiers: number;
  spark: number[];
  card: PromptCardData;
};

export type TrendingPage = { entries: TrendingEntry[]; total: number; computedAt: Date | null };

type Row = { id: string; rank: number; prev_rank: number | null; score: number; stars: number; copiers: number; spark: number[]; computed_at: Date };

/**
 * One page of the stored chart. Every row is joined back to the prompt and the public listing rule
 * is applied again here, so a prompt taken down since the last build never shows. `hub` is a hub
 * slug that the caller has already checked against the active hubs.
 */
export async function readChart(period: Period, hub: string | undefined, page: number): Promise<TrendingPage> {
  const where = Prisma.sql`t."period" = ${period} AND ${publicPrompt(samplesShown())}${
    hub
      ? Prisma.sql` AND EXISTS (SELECT 1 FROM "prompt_revision" r JOIN "hub" h ON h."id" = r."hub_id"
                    WHERE r."id" = p."published_revision_id" AND h."slug" = ${hub} AND h."is_active")`
      : Prisma.empty
  }`;
  const offset = (page - 1) * PAGE_SIZE;
  const [rows, counted] = await Promise.all([
    db.$queryRaw<Row[]>`
      SELECT p."id"::text AS "id", t."rank", t."prev_rank", t."score", t."stars", t."copiers", t."spark", t."computed_at"
        FROM "trending_rank" t JOIN "prompt" p ON p."id" = t."prompt_id"
       WHERE ${where}
       ORDER BY t."rank" LIMIT ${PAGE_SIZE}::int OFFSET ${offset}::int`,
    db.$queryRaw<{ n: number; computed_at: Date | null }[]>`
      SELECT count(*)::int AS "n", max(t."computed_at") AS "computed_at"
        FROM "trending_rank" t JOIN "prompt" p ON p."id" = t."prompt_id" WHERE ${where}`,
  ]);
  const cards = new Map((await listPublicCardsByIds(rows.map((row) => row.id))).map((card) => [card.id, card]));
  const entries = rows.flatMap((row, index): TrendingEntry[] => {
    const card = cards.get(row.id);
    return card
      ? [{ position: offset + index + 1, rank: row.rank, prevRank: row.prev_rank, score: row.score, stars: row.stars, copiers: row.copiers, spark: row.spark, card }]
      : [];
  });
  return { entries, total: counted[0]?.n ?? 0, computedAt: counted[0]?.computed_at ?? null };
}
