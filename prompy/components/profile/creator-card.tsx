import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { creatorHref } from "@/lib/profiles/links";
import type { CreatorSummary } from "@/lib/server/public-profiles";
import { AvatarThumb } from "./avatar-card";

/** A real creator in the directory and on the home page. */
export function CreatorCard({ creator }: { creator: CreatorSummary }) {
  const stars = `${creator.totalStars} ${creator.totalStars === 1 ? "star" : "stars"}`;
  return (
    <Link href={creatorHref(creator.handle)} className="creator-card">
      <AvatarThumb avatar={creator.avatar} />
      <span className="creator-card-text">
        <strong>{creator.displayName}</strong>
        <small>
          @{creator.handle}
          {creator.official ? " · Prompy team author" : ""} · {creator.published} published · {stars}
        </small>
        {creator.bio && <em>{creator.bio}</em>}
      </span>
      <ArrowUpRight size={18} aria-hidden="true" />
    </Link>
  );
}
