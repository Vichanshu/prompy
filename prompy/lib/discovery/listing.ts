/**
 * Prisma query pieces for public listings. Search queries (`q`) are handled
 * by lib/server/search; these pieces apply the shared filters. Kept free of database access so
 * they can be unit tested; lib/server/discovery.ts runs them.
 *
 * Privacy rules enforced here:
 * - Only public, published prompts with a published revision ever match.
 * - The card select names every column it reads and never touches
 *   prompt_revision_body, so locked prompt text cannot reach a listing.
 */
import type { Prisma } from "@/lib/generated/prisma/client";
import { avatarView, authorProfileSelect } from "@/lib/profiles/avatar";
import { authorHref } from "@/lib/profiles/links";
import { hubImage } from "./hub-art";
import { resolveOutputKind, safeHttpsUrl } from "@/lib/prompt-detail/output";
import { clipExcerpt } from "./output-preview";
import { initials, type BrowseCursor, type BrowseFilters, type ListingSort } from "./query";
import type { PromptCardData } from "./types";

/** Accounts under a ban that has not ended. Matches isActivelyBanned. */
export function activelyBannedWhere(now: Date): Prisma.UserWhereInput {
  return { banned: true, OR: [{ banExpires: null }, { banExpires: { gt: now } }] };
}

/**
 * Rows every public listing starts from. A banned creator's prompts are
 * unlisted everywhere until the ban ends; nothing is deleted. Uses only the
 * NOT key for the ban, so callers may spread this and add `owner` filters.
 */
export function publicPromptWhere(showSamples: boolean, now = new Date()): Prisma.PromptWhereInput {
  return {
    visibility: "public",
    status: "published",
    publishedRevisionId: { not: null },
    publishedAt: { not: null },
    NOT: [{ owner: { is: activelyBannedWhere(now) } }],
    ...(showSamples ? {} : { isSeed: false }),
  };
}

export function filtersWhere(filters: BrowseFilters): Prisma.PromptWhereInput[] {
  const and: Prisma.PromptWhereInput[] = [];
  if (filters.type) and.push({ type: filters.type });
  if (filters.access) and.push({ access: filters.access });
  if (filters.maxPrice !== undefined) {
    // Free prompts cost nothing, so they always fit under a maximum price.
    and.push({ OR: [{ access: "free" }, { priceMinor: { lte: filters.maxPrice * 100 } }] });
  }
  const revision: Prisma.PromptRevisionWhereInput[] = [];
  if (filters.hub) revision.push({ hub: { slug: filters.hub, isActive: true } });
  if (filters.language) revision.push({ language: filters.language });
  // Every chosen tag must be on the prompt.
  for (const slug of filters.tags ?? []) revision.push({ tags: { some: { tag: { slug } } } });
  if (filters.tool) {
    revision.push({ tags: { some: { tag: { slug: filters.tool, kind: "ai_tool" } } } });
  }
  if (revision.length) and.push({ publishedRevision: { is: { AND: revision } } });
  return and;
}

/**
 * Keyset order. Matches the partial indexes prompt_public_newest_idx
 * (published_at DESC, id) and prompt_public_stars_idx (star_count DESC, id).
 * Paging backwards runs the same order reversed, then flips the rows.
 */
export function listingOrder(
  sort: ListingSort,
  reverse = false,
): Prisma.PromptOrderByWithRelationInput[] {
  const main = reverse ? "asc" : "desc";
  const tie = reverse ? "desc" : "asc";
  return sort === "stars"
    ? [{ starCount: main }, { id: tie }]
    : [{ publishedAt: main }, { id: tie }];
}

/** Rows strictly after (or before) the cursor in listing order. */
export function cursorWhere(cursor: BrowseCursor): Prisma.PromptWhereInput {
  const forward = cursor.direction === "after";
  const idCompare = forward ? { gt: cursor.id } : { lt: cursor.id };
  if (cursor.sort === "stars") {
    const key = cursor.key as number;
    return {
      OR: [
        { starCount: forward ? { lt: key } : { gt: key } },
        { starCount: key, id: idCompare },
      ],
    };
  }
  const key = new Date(cursor.key as string);
  return {
    OR: [
      { publishedAt: forward ? { lt: key } : { gt: key } },
      { publishedAt: key, id: idCompare },
    ],
  };
}

export function cursorFor(
  row: { id: string; publishedAt: Date | null; starCount: number },
  sort: ListingSort,
  direction: BrowseCursor["direction"],
): BrowseCursor {
  return {
    sort,
    direction,
    key: sort === "stars" ? row.starCount : (row.publishedAt ?? new Date(0)).toISOString(),
    id: row.id,
  };
}

/** Exactly the columns a card needs. Never add the revision body here. */
export const cardSelect = {
  id: true,
  slug: true,
  type: true,
  access: true,
  priceMinor: true,
  currency: true,
  starCount: true,
  publishedAt: true,
  isSeed: true,
  owner: {
    select: {
      name: true,
      banned: true,
      banExpires: true,
      profile: { select: authorProfileSelect },
    },
  },
  publishedRevision: {
    select: {
      title: true,
      summary: true,
      hub: { select: { slug: true, name: true, imageKey: true, isActive: true } },
      tags: {
        select: { tag: { select: { slug: true, name: true, kind: true } } },
      },
      // The first saved example of the main prompt. Examples are always public
      // (even for paid prompts); the card only uses it when it is text.
      examples: {
        where: { variantId: null },
        orderBy: { position: "asc" },
        take: 1,
        select: { output: true, outputKind: true, outputImageUrl: true, outputUrl: true },
      },
    },
  },
} satisfies Prisma.PromptSelect;

export type CardRow = Prisma.PromptGetPayload<{ select: typeof cardSelect }>;

/** `cloudName` turns stored photo ids into URLs; without it the generated avatar shows. */
export function toCard(row: CardRow, cloudName?: string): PromptCardData {
  const revision = row.publishedRevision;
  const profile = row.owner?.profile;
  const name = profile?.displayName ?? row.owner?.name ?? "Former Prompy creator";
  return {
    id: row.id,
    slug: row.slug,
    type: row.type,
    title: revision?.title ?? "Untitled prompt",
    summary: revision?.summary ?? "",
    // A hidden hub has no page to link to, so the card shows none.
    hub: revision?.hub?.isActive
      ? { slug: revision.hub.slug, name: revision.hub.name, image: hubImage(revision.hub.imageKey) }
      : null,
    tags: (revision?.tags ?? [])
      .filter(({ tag }) => tag.kind !== "ai_tool")
      .map(({ tag }) => ({ slug: tag.slug, name: tag.name }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    access: row.access,
    priceMinor: row.access === "paid" ? row.priceMinor : null,
    currency: row.access === "paid" ? row.currency : null,
    starCount: row.starCount,
    author: {
      handle: profile?.handle ?? null,
      href: authorHref(row.owner, profile?.handle),
      name,
      initials: initials(name),
      avatar: profile ? avatarView(profile, cloudName) : null,
      official: profile?.isOfficial ?? false,
    },
    isSample: row.isSeed,
    outputPreview: textExcerpt(revision?.examples[0], revision?.hub?.slug ?? null),
  };
}

/**
 * Text examples only: code, image and website outputs get no card preview yet.
 * The kind is decided by the same rule as the detail page, so a card never
 * shows as text what the detail page shows as code or a website.
 */
export function textExcerpt(
  example:
    | { output: string; outputKind: string | null; outputImageUrl: string | null; outputUrl: string | null }
    | undefined,
  hubSlug: string | null,
): string | null {
  if (!example) return null;
  const kind = resolveOutputKind({
    kind: example.outputKind,
    hubSlug,
    output: example.output,
    visitUrl: safeHttpsUrl(example.outputUrl),
    imageUrl: safeHttpsUrl(example.outputImageUrl),
  });
  if (kind !== "text") return null;
  return clipExcerpt(example.output);
}
