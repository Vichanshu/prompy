"use client";

import Link from "next/link";
import { useState } from "react";
import { Pencil } from "lucide-react";
import { FollowButton } from "./follow-button";
import { StatChips } from "./stat-chips";

/** Chips plus the follow or edit action, sharing the live follower count. */
export function ProfileSocial({
  handle,
  official,
  followers,
  following,
  totalStars,
  published,
  viewer,
}: {
  handle: string;
  official: boolean;
  followers: number;
  following: number;
  totalStars: number;
  published: number;
  viewer: { isOwner: boolean; following: boolean; signedIn: boolean };
}) {
  const [count, setCount] = useState(followers);
  return (
    <>
      <StatChips followers={count} following={following} totalStars={totalStars} published={published} official={official} />
      <div className="profile-actions">
        {viewer.isOwner ? (
          <Link href="/settings" className="button button-outline">
            <Pencil size={15} aria-hidden="true" /> Edit profile
          </Link>
        ) : viewer.signedIn ? (
          <FollowButton handle={handle} initialFollowing={viewer.following} onCount={setCount} />
        ) : null}
      </div>
    </>
  );
}
