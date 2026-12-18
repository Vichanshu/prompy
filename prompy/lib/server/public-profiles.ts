import "server-only";
import { cache } from "react";
import { db } from "@/lib/db";
import type { Prisma } from "@/lib/generated/prisma/client";
import { cardSelect, publicPromptWhere } from "@/lib/discovery/listing";
import type { PromptCardData } from "@/lib/discovery/types";
import type { PromptType, PublicationStatus, Visibility } from "@/lib/domain";
import { avatarView, type AvatarView } from "@/lib/profiles/avatar";
import { decodeCollectionCursor, pageFromRows, type CollectionCursor } from "@/lib/profiles/cursor";
import { isHandleShaped } from "@/lib/profiles/handle";
import { isActivelyBanned } from "@/lib/profiles/links";
import {
  canOpenTab,
  COLLECTION_KINDS,
  COLLECTION_PAGE_SIZE,
  KIND_TYPE,
  TOP_PERFORMING_LIMIT,
  type CollectionKind,
  type CollectionTab,
} from "@/lib/profiles/tabs";
import { cloudinaryCloudName } from "./cloudinary";
import { samplesShown, serverCard } from "./discovery";
import { EDITABLE_REVISION_STATES } from "./drafts";
import { isFollowing } from "./follows";

/**
 * Public creator profiles. Rules:
 * - Only public, published items count or appear for visitors.
 * - Owner-only tabs (private, purchased, starred) are refused before any query
 *   runs, and their queries also filter by the owner's id.
 * - Banned accounts have no public profile.
 */

export type PublicProfile = {
  userId: string;
  handle: string;
  displayName: string;
  bio: string;
  official: boolean;
  avatar: AvatarView;
  joinedAt: string;
  followerCount: number;
  followingCount: number;
  stats: {
    published: number;
    totalStars: number;
    byKind: Record<CollectionKind, number>;
  };
  viewer: { isOwner: boolean; following: boolean; signedIn: boolean };
};

const profileSelect = {
  userId: true,
  handle: true,
  displayName: true,
  bio: true,
  isOfficial: true,
  avatarSeed: true,
  avatarKey: true,
  avatarVersion: true,
  followerCount: true,
  followingCount: true,
  createdAt: true,
  user: { select: { banned: true, banExpires: true } },
} satisfies Prisma.ProfileSelect;


/** Profile row for a handle (case-insensitive), or null if missing or banned. */
export async function findActiveProfileByHandle(handle: string) {
  if (!isHandleShaped(handle)) return null;
  const row = await db.profile.findUnique({ where: { handle }, select: profileSelect });
  if (!row || isActivelyBanned(row.user)) return null;
  return row;
}

const ownedPublicWhere = (ownerId: string): Prisma.PromptWhereInput => ({
  ...publicPromptWhere(samplesShown()),
  ownerId,
});

const TYPE_KIND = Object.fromEntries(
  COLLECTION_KINDS.map((kind) => [KIND_TYPE[kind], kind]),
) as Record<PromptType, CollectionKind>;

export async function profileStats(ownerId: string): Promise<PublicProfile["stats"]> {
  const groups = await db.prompt.groupBy({
    by: ["type"],
    where: ownedPublicWhere(ownerId),
    _count: { _all: true },
    _sum: { starCount: true },
  });
  const byKind: Record<CollectionKind, number> = { prompts: 0, skills: 0, workflows: 0 };
  let published = 0;
  let totalStars = 0;
  for (const group of groups) {
    byKind[TYPE_KIND[group.type]] = group._count._all;
    published += group._count._all;
    totalStars += group._sum.starCount ?? 0;
  }
  return { published, totalStars, byKind };
}

/** Deduplicated per request (metadata and page both ask for it). */
export const getPublicProfile = cache(loadPublicProfile);

async function loadPublicProfile(handle: string, viewerId: string | null): Promise<PublicProfile | null> {
  const row = await findActiveProfileByHandle(handle);
  if (!row) return null;
  const isOwner = viewerId === row.userId;
  const [stats, following] = await Promise.all([
    profileStats(row.userId),
    viewerId && !isOwner ? isFollowing(viewerId, row.userId) : Promise.resolve(false),
  ]);
  return {
    userId: row.userId,
    handle: row.handle,
    displayName: row.displayName,
    bio: row.bio ?? "",
    official: row.isOfficial,
    avatar: avatarView(row, cloudinaryCloudName()),
    joinedAt: row.createdAt.toISOString(),
    followerCount: row.followerCount,
    followingCount: row.followingCount,
    stats,
    viewer: { isOwner, following, signedIn: viewerId !== null },
  };
}

/** Each kind's public items, most starred first (ties: newest), capped. */
export async function listTopPerforming(ownerId: string): Promise<Record<CollectionKind, PromptCardData[]>> {
  const lists = await Promise.all(
    COLLECTION_KINDS.map((kind) =>
      db.prompt.findMany({
        where: { ...ownedPublicWhere(ownerId), type: KIND_TYPE[kind] },
        orderBy: [{ starCount: "desc" }, { publishedAt: "desc" }, { id: "asc" }],
        take: TOP_PERFORMING_LIMIT,
        select: cardSelect,
      }),
    ),
  );
  return Object.fromEntries(
    COLLECTION_KINDS.map((kind, index) => [kind, lists[index].map(serverCard)]),
  ) as Record<CollectionKind, PromptCardData[]>;
}

// ---------------------------------------------------------------------------
// Collection pages
// ---------------------------------------------------------------------------

/** An owner's own unpublished item. Titles only, never prompt text. */
export type PrivateItem = {
  id: string;
  slug: string;
  /** Has a revision the editor can open (editing or changes requested). */
  editable: boolean;
  /** Has a published revision the owner can view on its details page. */
  viewable: boolean;
  type: PromptType;
  title: string;
  summary: string;
  status: PublicationStatus;
  visibility: Visibility;
  updatedAt: string;
};

export type CollectionEntry =
  | { kind: "card"; card: PromptCardData }
  | { kind: "private"; item: PrivateItem };

export type CollectionPage = {
  entries: CollectionEntry[];
  /** True when a cursor led to an empty page (the list changed): offer the first page. */
  stale: boolean;
  next: string | null;
  prev: string | null;
};

type Key = { at: Date; id: string };

/** (time, id) keyset where newest comes first; ids break ties ascending. */
function keyset<T extends string, I extends string>(
  cursor: CollectionCursor | null,
  timeField: T,
  idField: I,
) {
  if (!cursor) return {};
  const forward = cursor.direction === "after";
  return {
    OR: [
      { [timeField]: forward ? { lt: cursor.at } : { gt: cursor.at } },
      { [timeField]: cursor.at, [idField]: forward ? { gt: cursor.id } : { lt: cursor.id } },
    ],
  };
}

function order<T extends string, I extends string>(cursor: CollectionCursor | null, timeField: T, idField: I) {
  const backwards = cursor?.direction === "before";
  return [
    { [timeField]: backwards ? "asc" : "desc" },
    { [idField]: backwards ? "desc" : "asc" },
  ] as const;
}

const take = COLLECTION_PAGE_SIZE + 1;

async function publicTab(ownerId: string, type: PromptType | undefined, cursor: CollectionCursor | null) {
  const rows = await db.prompt.findMany({
    where: { AND: [ownedPublicWhere(ownerId), { type }, keyset(cursor, "publishedAt", "id")] },
    orderBy: order(cursor, "publishedAt", "id") as unknown as Prisma.PromptOrderByWithRelationInput[],
    take,
    select: cardSelect,
  });
  const page = pageFromRows(rows, COLLECTION_PAGE_SIZE, cursor, "public", (row) => ({
    at: row.publishedAt ?? new Date(0),
    id: row.id,
  }));
  return { ...page, entries: page.items.map((row) => ({ kind: "card" as const, card: serverCard(row) })) };
}

async function privateTab(ownerId: string, type: PromptType | undefined, cursor: CollectionCursor | null) {
  // Everything the owner has that is not publicly listed: drafts, items in
  // review, rejected and archived ones.
  const rows = await db.prompt.findMany({
    where: {
      AND: [
        { ownerId, type },
        { NOT: { visibility: "public", status: "published" } },
        keyset(cursor, "updatedAt", "id"),
      ],
    },
    orderBy: order(cursor, "updatedAt", "id") as unknown as Prisma.PromptOrderByWithRelationInput[],
    take,
    select: {
      id: true,
      slug: true,
      type: true,
      status: true,
      visibility: true,
      updatedAt: true,
      publishedRevisionId: true,
      _count: { select: { revisions: { where: { state: { in: [...EDITABLE_REVISION_STATES] } } } } },
      revisions: { orderBy: { version: "desc" }, take: 1, select: { title: true, summary: true } },
    },
  });
  const page = pageFromRows(rows, COLLECTION_PAGE_SIZE, cursor, "private", (row): Key => ({
    at: row.updatedAt,
    id: row.id,
  }));
  return {
    ...page,
    entries: page.items.map((row) => ({
      kind: "private" as const,
      item: {
        id: row.id,
        slug: row.slug,
        editable: row._count.revisions > 0,
        viewable: row.publishedRevisionId !== null,
        type: row.type,
        title: row.revisions[0]?.title || "Untitled",
        summary: row.revisions[0]?.summary ?? "",
        status: row.status,
        visibility: row.visibility,
        updatedAt: row.updatedAt.toISOString(),
      },
    })),
  };
}

async function purchasedTab(ownerId: string, type: PromptType | undefined, cursor: CollectionCursor | null) {
  const rows = await db.entitlement.findMany({
    where: { AND: [{ buyerId: ownerId, status: "active", prompt: { type } }, keyset(cursor, "grantedAt", "id")] },
    orderBy: order(cursor, "grantedAt", "id") as unknown as Prisma.EntitlementOrderByWithRelationInput[],
    take,
    select: { id: true, grantedAt: true, prompt: { select: { ...cardSelect, archivedByStaff: true } } },
  });
  const page = pageFromRows(rows, COLLECTION_PAGE_SIZE, cursor, "purchased", (row): Key => ({
    at: row.grantedAt,
    id: row.id,
  }));
  // A staff takedown also closes the prompt's examples to buyers (the detail
  // page refuses them), so such a card carries no example preview.
  return {
    ...page,
    entries: page.items.map((row) => {
      const card = serverCard(row.prompt);
      return { kind: "card" as const, card: row.prompt.archivedByStaff ? { ...card, outputPreview: null } : card };
    }),
  };
}

async function starredTab(ownerId: string, type: PromptType | undefined, cursor: CollectionCursor | null) {
  // Only items that are still public: a star never reveals a private prompt.
  const rows = await db.star.findMany({
    where: {
      AND: [
        { userId: ownerId, prompt: { ...publicPromptWhere(samplesShown()), type } },
        keyset(cursor, "createdAt", "promptId"),
      ],
    },
    orderBy: order(cursor, "createdAt", "promptId") as unknown as Prisma.StarOrderByWithRelationInput[],
    take,
    select: { promptId: true, createdAt: true, prompt: { select: cardSelect } },
  });
  const page = pageFromRows(rows, COLLECTION_PAGE_SIZE, cursor, "starred", (row): Key => ({
    at: row.createdAt,
    id: row.promptId,
  }));
  return { ...page, entries: page.items.map((row) => ({ kind: "card" as const, card: serverCard(row.prompt) })) };
}

/**
 * One page of a profile collection (or, with kind "all", of every kind, for the
 * dashboard). Returns null when the viewer may not open the tab, which the page
 * turns into a 404 so the URL reveals nothing.
 */
export async function listCollection(
  ownerId: string,
  viewerId: string | null,
  kind: CollectionKind | "all",
  tab: CollectionTab,
  rawCursor: unknown,
): Promise<CollectionPage | null> {
  if (!canOpenTab(tab, viewerId === ownerId)) return null;
  const cursor = decodeCollectionCursor(rawCursor, tab);
  // "all" (the dashboard) leaves the type out of the filter.
  const type = kind === "all" ? undefined : KIND_TYPE[kind];
  const result =
    tab === "public"
      ? await publicTab(ownerId, type, cursor)
      : tab === "private"
        ? await privateTab(ownerId, type, cursor)
        : tab === "purchased"
          ? await purchasedTab(ownerId, type, cursor)
          : await starredTab(ownerId, type, cursor);
  return {
    entries: result.entries,
    stale: cursor !== null && result.entries.length === 0,
    next: result.next,
    prev: result.prev,
  };
}

// ---------------------------------------------------------------------------
// Creators directory
// ---------------------------------------------------------------------------

export const CREATORS_PAGE_SIZE = 48;
export const CREATORS_MAX_PAGE = 50;

export type CreatorSummary = {
  handle: string;
  displayName: string;
  bio: string;
  official: boolean;
  avatar: AvatarView;
  published: number;
  totalStars: number;
};

/** Most official creators shown at the top of the first page. */
export const OFFICIAL_CREATORS_MAX = 24;

const activeOwner = (): Prisma.UserWhereInput => ({
  OR: [{ banned: false }, { banned: null }, { banExpires: { lte: new Date() } }],
});

/** Creators of one group (official or not) with public work, most stars first. */
async function creatorGroups(official: boolean, skip: number, take: number) {
  return db.prompt.groupBy({
    by: ["ownerId"],
    where: {
      ...publicPromptWhere(samplesShown()),
      ownerId: { not: null },
      owner: { AND: [activeOwner(), { profile: { is: { isOfficial: official } } }] },
    },
    _count: { _all: true },
    _sum: { starCount: true },
    orderBy: [{ _sum: { starCount: "desc" } }, { ownerId: "asc" }],
    skip,
    take,
  });
}

/**
 * Creators with at least one public item. Prompy team authors come first (on
 * page one, before paging starts), then everyone else by total stars. Banned
 * accounts are left out. Page numbers are capped.
 */
export async function listCreators(page: number): Promise<{ creators: CreatorSummary[]; hasMore: boolean }> {
  const safePage = Math.min(Math.max(1, Math.trunc(page) || 1), CREATORS_MAX_PAGE);
  const [officials, groups] = await Promise.all([
    safePage === 1 ? creatorGroups(true, 0, OFFICIAL_CREATORS_MAX) : Promise.resolve([]),
    creatorGroups(false, (safePage - 1) * CREATORS_PAGE_SIZE, CREATORS_PAGE_SIZE + 1),
  ]);
  const visible = [...officials, ...groups.slice(0, CREATORS_PAGE_SIZE)];
  const ids = visible.map((group) => group.ownerId).filter((id): id is string => Boolean(id));
  const profiles = await db.profile.findMany({ where: { userId: { in: ids } }, select: profileSelect });
  const byId = new Map(profiles.map((profile) => [profile.userId, profile]));
  const cloudName = cloudinaryCloudName();
  const creators = visible.flatMap((group) => {
    const profile = group.ownerId ? byId.get(group.ownerId) : undefined;
    if (!profile) return [];
    return [
      {
        handle: profile.handle,
        displayName: profile.displayName,
        bio: profile.bio ?? "",
        official: profile.isOfficial,
        avatar: avatarView(profile, cloudName),
        published: group._count._all,
        totalStars: group._sum.starCount ?? 0,
      },
    ];
  });
  return { creators, hasMore: groups.length > CREATORS_PAGE_SIZE };
}
