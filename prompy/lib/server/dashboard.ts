import "server-only";
import { cache } from "react";
import { db } from "@/lib/db";
import { publicPromptWhere } from "@/lib/discovery/listing";
import type { LibraryCounts, LibraryItem, StageCounts } from "@/lib/library/types";
import type { AvatarView } from "@/lib/profiles/avatar";
import { samplesShown } from "./discovery";
import { countStages, libraryCountsFrom, listLibrary, listTopPublished } from "./library";
import { getOwnProfile } from "./profiles";
import { listCollection, profileStats, type CollectionPage } from "./public-profiles";

/**
 * The owner's dashboard. Every function takes the user from the session (the
 * caller passes `session.user`); nothing here accepts an id from a URL or a
 * request body, so there is no way to read someone else's dashboard.
 */

/** What every dashboard page shows: who you are and how many items each section has. */
export type DashboardFrame = {
  handle: string;
  displayName: string;
  official: boolean;
  avatar: AvatarView;
  stages: StageCounts;
  counts: LibraryCounts & { starred: number; purchases: number };
};

export type DashboardOverview = {
  followers: number;
  following: number;
  /** Stars on the owner's public, published items (the number visitors see too). */
  starsReceived: number;
  /** Latest edits among private items and drafts. */
  recent: LibraryItem[];
  /** Most starred published items. */
  top: LibraryItem[];
};

export const RECENT_LIMIT = 4;

async function loadFrame(user: { id: string; name: string }): Promise<DashboardFrame> {
  // Creates the profile on first visit, like /me and /settings do.
  const [profile, stages, starred, purchases] = await Promise.all([
    getOwnProfile(user),
    countStages(user.id),
    // Same filter as the Starred list: only stars on items that are still public.
    db.star.count({ where: { userId: user.id, prompt: publicPromptWhere(samplesShown()) } }),
    db.entitlement.count({ where: { buyerId: user.id, status: "active" } }),
  ]);
  return {
    handle: profile.handle,
    displayName: profile.displayName,
    official: profile.official,
    avatar: profile.avatar,
    stages,
    counts: { ...libraryCountsFrom(stages), starred, purchases },
  };
}

/** Deduplicated per request (metadata and page both ask for it). */
export const getDashboardFrame = cache(loadFrame);

export async function getDashboardOverview(userId: string): Promise<DashboardOverview> {
  const [profile, stats, recentPrivate, recentDrafts, top] = await Promise.all([
    db.profile.findUnique({ where: { userId }, select: { followerCount: true, followingCount: true } }),
    profileStats(userId),
    listLibrary(userId, "private", RECENT_LIMIT, null),
    listLibrary(userId, "drafts", RECENT_LIMIT, null),
    listTopPublished(userId, RECENT_LIMIT),
  ]);
  const recent = [...recentPrivate.items, ...recentDrafts.items]
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id))
    .slice(0, RECENT_LIMIT);
  return {
    followers: profile?.followerCount ?? 0,
    following: profile?.followingCount ?? 0,
    starsReceived: stats.totalStars,
    recent,
    top,
  };
}

/** The signed-in user's starred items, every kind, newest star first. */
export async function listOwnStarred(userId: string, rawCursor: unknown): Promise<CollectionPage> {
  // The owner always may open their own tab, so this is never null.
  return (await listCollection(userId, userId, "all", "starred", rawCursor))!;
}

/** The signed-in user's active purchases, every kind, newest first. */
export async function listOwnPurchases(userId: string, rawCursor: unknown): Promise<CollectionPage> {
  return (await listCollection(userId, userId, "all", "purchased", rawCursor))!;
}
