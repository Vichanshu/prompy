import "server-only";
import { db } from "@/lib/db";
import { HttpError } from "./http-error";
import { ensureProfile } from "./profiles";
import { findActiveProfileByHandle } from "./public-profiles";

export type FollowState = { following: boolean; followerCount: number };

/**
 * Follow rows are facts about two accounts. Counts come from the database
 * trigger, never from counting here. Lists of who follows whom are not served
 * by this app (the admin website reads them).
 */
async function target(handle: string, followerId: string) {
  const profile = await findActiveProfileByHandle(handle);
  if (!profile) throw new HttpError(404, "That profile does not exist.");
  if (profile.userId === followerId) throw new HttpError(400, "You cannot follow yourself.");
  return profile.userId;
}

async function state(followerId: string, followeeId: string): Promise<FollowState> {
  const [row, profile] = await Promise.all([
    db.follow.findUnique({
      where: { followerId_followeeId: { followerId, followeeId } },
      select: { followerId: true },
    }),
    db.profile.findUnique({ where: { userId: followeeId }, select: { followerCount: true } }),
  ]);
  return { following: Boolean(row), followerCount: profile?.followerCount ?? 0 };
}

export async function follow(follower: { id: string; name: string }, handle: string) {
  const followeeId = await target(handle, follower.id);
  // The follower's own count lives on their profile, so it must exist first.
  await ensureProfile(follower);
  // Idempotent: a repeated or parallel follow is a no-op, not an error.
  await db.follow.createMany({ data: [{ followerId: follower.id, followeeId }], skipDuplicates: true });
  return state(follower.id, followeeId);
}

export async function unfollow(follower: { id: string }, handle: string) {
  const followeeId = await target(handle, follower.id);
  await db.follow.deleteMany({ where: { followerId: follower.id, followeeId } });
  return state(follower.id, followeeId);
}

export async function isFollowing(followerId: string, followeeId: string) {
  if (followerId === followeeId) return false;
  const row = await db.follow.findUnique({
    where: { followerId_followeeId: { followerId, followeeId } },
    select: { followerId: true },
  });
  return Boolean(row);
}
