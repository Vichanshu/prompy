import "server-only";
import { db } from "@/lib/db";
import { hubImage } from "@/lib/discovery/hub-art";
import {
  cardSelect,
  cursorFor,
  cursorWhere,
  filtersWhere,
  listingOrder,
  publicPromptWhere,
  toCard,
  type CardRow,
} from "@/lib/discovery/listing";
import { cleanTags, encodeCursor, PAGE_SIZE, type BrowseQuery } from "@/lib/discovery/query";
import type {
  BrowseFilterOptions,
  BrowsePageData,
  HubSummary,
  PromptCardData,
  TagLink,
  TagSummary,
} from "@/lib/discovery/types";
import { cloudinaryCloudName } from "./cloudinary";
import { serverEnv } from "./env";

/** Card for a listing row, with the author's avatar URL resolved. */
export const serverCard = (row: CardRow) => toCard(row, cloudinaryCloudName());

const visible = () => publicPromptWhere(serverEnv.showSampleContent);

/** Whether listings include seeded sample prompts in this deployment. */
export const samplesShown = () => serverEnv.showSampleContent;

/**
 * One page of public prompts. Published public metadata only: the query
 * selects through cardSelect, which never reads prompt text.
 */
export async function listPublicPrompts(
  query: BrowseQuery,
  limit = PAGE_SIZE,
): Promise<BrowsePageData> {
  const base = { AND: [visible(), ...filtersWhere(query.filters)] };
  const { cursor } = query;
  // "relevance" needs a search query; listings fall back to newest.
  const sort = query.sort === "relevance" ? "newest" : query.sort;
  const backwards = cursor?.direction === "before";
  const where = cursor ? { AND: [base, cursorWhere(cursor)] } : base;

  const [rows, total] = await Promise.all([
    db.prompt.findMany({
      where,
      orderBy: listingOrder(sort, backwards),
      take: limit + 1,
      select: cardSelect,
    }),
    db.prompt.count({ where: base }),
  ]);

  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit);
  if (backwards) page.reverse();

  const first = page[0];
  const last = page[page.length - 1];
  // Forward: a cursor means earlier pages exist; extra row means later ones.
  // Backward: we came from a later page; extra row means earlier ones exist.
  const hasPrevious = backwards ? hasMore : Boolean(cursor);
  const hasNext = backwards ? true : hasMore;

  return {
    prompts: page.map(serverCard),
    total,
    nextCursor:
      hasNext && last ? encodeCursor(cursorFor(last, sort, "after")) : null,
    prevCursor:
      hasPrevious && first ? encodeCursor(cursorFor(first, sort, "before")) : null,
    hasPrevious,
  };
}

/**
 * Cards for these slugs, in the order given, leaving out any that are not
 * publicly listed here (missing, private, a hidden sample, a banned creator).
 * Used by the curated collections, which name their prompts by slug.
 */
export async function listPublicCardsBySlugs(slugs: string[]): Promise<PromptCardData[]> {
  const wanted = [...new Set(slugs)];
  if (!wanted.length) return [];
  const rows = await db.prompt.findMany({
    where: { AND: [visible(), { slug: { in: wanted } }] },
    select: cardSelect,
  });
  const bySlug = new Map(rows.map((row) => [row.slug, row]));
  return wanted.flatMap((slug) => {
    const row = bySlug.get(slug);
    return row ? [serverCard(row)] : [];
  });
}

/**
 * Cards for these prompt ids, in the order given, leaving out any that are not publicly listed
 * right now (taken down, archived, a hidden sample, a banned creator). Used by Trending, whose
 * stored chart can be a night old: this is the check that makes a takedown show at once.
 */
export async function listPublicCardsByIds(ids: string[]): Promise<PromptCardData[]> {
  const wanted = [...new Set(ids)];
  if (!wanted.length) return [];
  const rows = await db.prompt.findMany({
    where: { AND: [visible(), { id: { in: wanted } }] },
    select: cardSelect,
  });
  const byId = new Map(rows.map((row) => [row.id, row]));
  return wanted.flatMap((id) => {
    const row = byId.get(id);
    return row ? [serverCard(row)] : [];
  });
}

/** A few prompts for the home page: most starred, then newest. */
export async function listFeaturedPrompts(limit = 4): Promise<PromptCardData[]> {
  const rows = await db.prompt.findMany({
    where: visible(),
    orderBy: [{ starCount: "desc" }, { publishedAt: "desc" }, { id: "asc" }],
    take: limit,
    select: cardSelect,
  });
  return rows.map(serverCard);
}

/** Active hubs in display order, with their visible prompt counts. */
export async function listHubs(): Promise<HubSummary[]> {
  const [hubs, counts] = await Promise.all([
    db.hub.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: { id: true, slug: true, name: true, description: true, imageKey: true },
    }),
    db.promptRevision.groupBy({
      by: ["hubId"],
      where: { publishedFor: { is: visible() } },
      _count: { _all: true },
    }),
  ]);
  const byHub = new Map(counts.map((row) => [row.hubId, row._count._all]));
  return hubs.map((hub) => ({
    slug: hub.slug,
    name: hub.name,
    description: hub.description,
    image: hubImage(hub.imageKey),
    promptCount: byHub.get(hub.id) ?? 0,
  }));
}

export async function getHub(slug: string): Promise<(HubSummary & { id: string }) | null> {
  const [hubs, row] = await Promise.all([listHubs(), db.hub.findUnique({ where: { slug }, select: { id: true } })]);
  const hub = hubs.find((item) => item.slug === slug);
  return hub && row ? { ...hub, id: row.id } : null;
}

/** Most tags any one public list shows (the /tags page and the filter menus). */
export const MAX_LISTED_TAGS = 200;

/**
 * Tags used by visible published prompts, most used first, with their counts.
 * Only published revisions are counted, so a tag that only drafts use (anyone's)
 * never appears. `hub` narrows the count to one active hub.
 */
export async function listPublicTags(
  options: { hub?: string; limit?: number } = {},
): Promise<TagSummary[]> {
  const limit = Math.min(Math.max(1, Math.trunc(options.limit ?? MAX_LISTED_TAGS)), MAX_LISTED_TAGS);
  const counts = await db.revisionTag.groupBy({
    by: ["tagId"],
    where: {
      revision: {
        publishedFor: { is: visible() },
        ...(options.hub ? { hub: { slug: options.hub, isActive: true } } : {}),
      },
    },
    _count: { tagId: true },
    orderBy: [{ _count: { tagId: "desc" } }, { tagId: "asc" }],
    take: limit,
  });
  if (!counts.length) return [];
  const tags = await db.tag.findMany({
    where: { id: { in: counts.map((row) => row.tagId) } },
    select: { id: true, slug: true, name: true, kind: true },
  });
  const byId = new Map(tags.map((tag) => [tag.id, tag]));
  return counts.flatMap((row) => {
    const tag = byId.get(row.tagId);
    // A tag removed between the two reads is skipped.
    return tag
      ? [{ slug: tag.slug, name: tag.name, aiTool: tag.kind === "ai_tool", promptCount: row._count.tagId }]
      : [];
  });
}

/**
 * The tags among `slugs` that a visible prompt uses, in the order given.
 * Anything else (unknown, or used only by drafts) is left out, so a tag's
 * name is never revealed just because someone guessed its slug.
 */
export async function getPublicTags(slugs: string[]): Promise<(TagLink & { aiTool: boolean })[]> {
  const wanted = cleanTags(slugs);
  if (!wanted.length) return [];
  const rows = await db.tag.findMany({
    where: {
      slug: { in: wanted },
      revisions: { some: { revision: { publishedFor: { is: visible() } } } },
    },
    select: { slug: true, name: true, kind: true },
  });
  const bySlug = new Map(rows.map((row) => [row.slug, row]));
  return wanted.flatMap((slug) => {
    const row = bySlug.get(slug);
    return row ? [{ slug: row.slug, name: row.name, aiTool: row.kind === "ai_tool" }] : [];
  });
}

/** Every tag a visible prompt uses, for the sitemap: no menu limit, only the visibility rule. */
export async function listAllPublicTagSlugs(limit: number): Promise<string[]> {
  const rows = await db.tag.findMany({
    where: { revisions: { some: { revision: { publishedFor: { is: visible() } } } } },
    orderBy: { slug: "asc" },
    take: limit,
    select: { slug: true },
  });
  return rows.map((row) => row.slug);
}

export async function getPublicTag(slug: string) {
  const [tag] = await getPublicTags([slug]);
  return tag ?? null;
}

const byName = (a: TagLink, b: TagLink) => a.name.localeCompare(b.name);

/** Tags, AI tools and languages that visible prompts actually use. */
export async function listFilterOptions(): Promise<BrowseFilterOptions> {
  const [tags, languages] = await Promise.all([
    listPublicTags(),
    db.promptRevision.findMany({
      where: { publishedFor: { is: visible() } },
      distinct: ["language"],
      orderBy: { language: "asc" },
      select: { language: true },
    }),
  ]);
  const link = ({ slug, name }: TagLink) => ({ slug, name });
  return {
    tags: tags.filter((tag) => !tag.aiTool).map(link).sort(byName),
    aiTools: tags.filter((tag) => tag.aiTool).map(link).sort(byName),
    languages: languages.map((row) => row.language),
  };
}
