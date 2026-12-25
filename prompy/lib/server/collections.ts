import "server-only";
import { db } from "@/lib/db";
import { collections, type CollectionDefinition } from "@/lib/collections/definitions";
import { collectionWhere } from "@/lib/collections/query";
import { cardSelect, cursorFor, cursorWhere, listingOrder } from "@/lib/discovery/listing";
import { encodeCursor, PAGE_SIZE, type BrowseCursor } from "@/lib/discovery/query";
import type { BrowsePageData } from "@/lib/discovery/types";
import { serverCard, samplesShown } from "./discovery";

export type CollectionSummary = CollectionDefinition & {
  total: number;
  previews: { title: string; isSample: boolean }[];
};

/** Live, bounded previews; the count is not capped by the preview size. Empty
 * themes stay accessible at their stable URL but are omitted from discovery.
 */
export async function listCollections(): Promise<CollectionSummary[]> {
  const now = new Date();
  const summaries = await Promise.all(collections.map(async (collection) => {
    const where = collectionWhere(collection, samplesShown(), now);
    const [total, rows] = await db.$transaction([
      db.prompt.count({ where }),
      db.prompt.findMany({
        where, orderBy: listingOrder("newest"), take: 3,
        select: { isSeed: true, publishedRevision: { select: { title: true } } },
      }),
    ], { isolationLevel: "RepeatableRead" });
    return { ...collection, total, previews: rows.map((row) => ({ title: row.publishedRevision!.title, isSample: row.isSeed })) };
  }));
  return summaries.filter((collection) => collection.total > 0);
}

/** Keyset paging keeps growing collections accessible. Count and cards use
 * one visibility rule and a consistent database snapshot.
 */
export async function listCollectionPrompts(collection: CollectionDefinition, cursor: BrowseCursor | null, limit = PAGE_SIZE): Promise<BrowsePageData> {
  const base = collectionWhere(collection, samplesShown());
  const backwards = cursor?.direction === "before";
  const [rows, total] = await db.$transaction([
    db.prompt.findMany({
      where: cursor ? { AND: [base, cursorWhere(cursor)] } : base,
      orderBy: listingOrder("newest", backwards), take: limit + 1, select: cardSelect,
    }),
    db.prompt.count({ where: base }),
  ], { isolationLevel: "RepeatableRead" });
  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit);
  if (backwards) page.reverse();
  const first = page[0];
  const last = page.at(-1);
  const hasPrevious = backwards ? hasMore : Boolean(cursor);
  const hasNext = backwards ? Boolean(cursor) : hasMore;
  return {
    prompts: page.map(serverCard), total, hasPrevious,
    prevCursor: hasPrevious && first ? encodeCursor(cursorFor(first, "newest", "before")) : null,
    nextCursor: hasNext && last ? encodeCursor(cursorFor(last, "newest", "after")) : null,
  };
}
