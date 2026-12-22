import "server-only";
import { db } from "@/lib/db";
import { Prisma } from "@/lib/generated/prisma/client";
import { publicPromptWhere } from "@/lib/discovery/listing";
import type { PromptCardData } from "@/lib/discovery/types";
import { isPromptId } from "@/lib/library/query";
import { STAR_MESSAGES, type StarState } from "@/lib/stars/state";
import { getSettings } from "./settings";
import { samplesShown } from "./discovery";
import { HttpError } from "./http-error";
import { publicListingConditions } from "./listing-sql";
import { addToWindow } from "./rate-limit";
import type { CollectionPage } from "./public-profiles";

/**
 * Starring. One star per person per prompt (primary key), counts kept by the
 * database trigger (never written here), and only publicly listed prompts can
 * gain a star: the same rule as every listing, checked here and again by the
 * star_guard trigger. Who starred a prompt is never served; only the count.
 */

const notFound = () => new HttpError(404, STAR_MESSAGES.notFound);

/** The prompt's public count, or null when it is not publicly listed here. */
async function listedCount(promptId: string): Promise<number | null> {
  const row = await db.prompt.findFirst({
    where: { AND: [publicPromptWhere(samplesShown()), { id: promptId }] },
    select: { starCount: true },
  });
  return row ? row.starCount : null;
}

/** Counts every attempt, valid or not, so the limit also slows probing. */
async function spend(userId: string) {
  const used = await addToWindow(`stars:${userId}`, 60);
  if (used > (await getSettings()).star_changes_per_minute) throw new HttpError(429, STAR_MESSAGES.rateLimited);
}

/** The star_guard trigger refused the row (the prompt stopped being listed meanwhile). */
const refusedByDatabase = (error: unknown) =>
  error instanceof Error && error.message.includes("prompy_star_not_allowed");

/**
 * The caller's star and the public count in one statement, so both come from
 * one snapshot: a change from another tab can never give an answer like
 * "starred, 0 stars". No row means the prompt is not publicly listed.
 */
async function stateAfterWrite(userId: string, promptId: string): Promise<StarState> {
  const rows = await db.$queryRaw<{ starred: boolean; star_count: number }[]>`
    SELECT EXISTS (SELECT 1 FROM "star" s WHERE s."user_id" = ${userId} AND s."prompt_id" = p."id") AS "starred",
           p."star_count"
      FROM "prompt" p
     WHERE p."id" = ${promptId}::uuid
       AND ${Prisma.join(publicListingConditions(samplesShown()), " AND ")}`;
  const row = rows[0];
  return row ? { starred: row.starred, starCount: Number(row.star_count) } : { starred: false, starCount: null };
}

/**
 * Stars a publicly listed prompt. Repeating it is a no-op. Unknown, private,
 * draft, archived, hidden-sample and banned-creator prompts all get the same
 * 404, so nobody can find out that a private prompt exists. `onChange` runs
 * only when a star was really added.
 */
export async function starPrompt(userId: string, promptId: string, onChange?: () => void): Promise<StarState> {
  if (!isPromptId(promptId)) throw notFound();
  await spend(userId);
  if ((await listedCount(promptId)) === null) throw notFound();
  try {
    const { count } = await db.star.createMany({ data: [{ userId, promptId }], skipDuplicates: true });
    if (count) onChange?.();
  } catch (error) {
    if (refusedByDatabase(error)) throw notFound();
    throw error;
  }
  return stateAfterWrite(userId, promptId);
}

/**
 * Removes the caller's own star, whatever state the prompt is in now, so a
 * star on a prompt that was unpublished can still be cleaned up. The answer
 * is the same whether a star existed or not, and carries a count only for a
 * publicly listed prompt. `onChange` runs only when a star was really removed.
 */
export async function unstarPrompt(userId: string, promptId: string, onChange?: () => void): Promise<StarState> {
  if (!isPromptId(promptId)) throw notFound();
  await spend(userId);
  // Same lock order as starring (star_guard): the prompt row first, then the
  // star row. Deleting first and locking the prompt in the count trigger could
  // deadlock against a parallel star of the same prompt.
  // One statement, no transaction to wait for: the prompt row is locked when
  // the subquery yields it, before the star row is deleted.
  const removed = await db.$executeRaw`
    DELETE FROM "star" s
     USING (SELECT "id" FROM "prompt" WHERE "id" = ${promptId}::uuid FOR NO KEY UPDATE) p
     WHERE s."prompt_id" = p."id" AND s."user_id" = ${userId}`;
  if (removed) onChange?.();
  return { starred: false, starCount: await listedCount(promptId) };
}

/** Which of these prompts the viewer starred, in one query. */
export async function starredIdsFor(viewerId: string | null, promptIds: string[]): Promise<Set<string>> {
  const ids = [...new Set(promptIds)];
  if (!viewerId || !ids.length) return new Set();
  const rows = await db.star.findMany({
    where: { userId: viewerId, promptId: { in: ids } },
    select: { promptId: true },
  });
  return new Set(rows.map((row) => row.promptId));
}

/** Whether the viewer starred one prompt (the details page). */
export async function hasStarred(viewerId: string | null, promptId: string): Promise<boolean> {
  return (await starredIdsFor(viewerId, [promptId])).has(promptId);
}

/** Cards with the viewer's own star state filled in. */
export async function withViewerStars(cards: PromptCardData[], viewerId: string | null): Promise<PromptCardData[]> {
  const starred = await starredIdsFor(viewerId, cards.map((card) => card.id));
  return cards.map((card) => ({ ...card, starred: starred.has(card.id) }));
}

/** The same for a profile or dashboard collection page. */
export async function pageWithViewerStars(page: CollectionPage, viewerId: string | null): Promise<CollectionPage> {
  const cards = page.entries.flatMap((entry) => (entry.kind === "card" ? [entry.card] : []));
  const starred = await starredIdsFor(viewerId, cards.map((card) => card.id));
  return {
    ...page,
    entries: page.entries.map((entry) =>
      entry.kind === "card" ? { ...entry, card: { ...entry.card, starred: starred.has(entry.card.id) } } : entry,
    ),
  };
}

/** The same for lists keyed by kind (top performing on a profile). */
export async function listsWithViewerStars<K extends string>(
  lists: Record<K, PromptCardData[]>,
  viewerId: string | null,
): Promise<Record<K, PromptCardData[]>> {
  const all = Object.values<PromptCardData[]>(lists).flat();
  const starred = await starredIdsFor(viewerId, all.map((card) => card.id));
  return Object.fromEntries(
    Object.entries<PromptCardData[]>(lists).map(([kind, cards]) => [
      kind,
      cards.map((card) => ({ ...card, starred: starred.has(card.id) })),
    ]),
  ) as Record<K, PromptCardData[]>;
}
