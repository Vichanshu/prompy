import "server-only";
import { cloudinaryCloudName } from "./cloudinary";
import { cache } from "react";
import { db } from "@/lib/db";
import { listingSelect, revisionSelect, toPromptDetail } from "@/lib/prompt-detail/serialize";
import type { PromptDetail } from "@/lib/prompt-detail/types";
import { decidePromptAccess, isUnlocked, readPromptText } from "./prompt-access";
import { hasStarred } from "./stars";

/**
 * The prompt details page and GET /api/prompts/:slug. Returns null when the
 * prompt does not exist or the viewer may not see it (callers answer 404).
 *
 * Access is decided by lib/server/prompt-access.ts before any prompt text is
 * read: for a locked paid prompt the body tables are never queried, so the
 * text cannot reach the page, its React payload, its metadata or an API
 * response. `viewerId` must come from the verified session.
 *
 * Deduplicated per request only (React cache), so page metadata and the page
 * share one lookup; nothing is cached across requests or viewers.
 */
export const getPromptDetail = cache(async function getPromptDetail(
  slug: string,
  viewerId: string | null,
): Promise<PromptDetail | null> {
  const listing = await db.prompt.findUnique({ where: { slug }, select: listingSelect });
  if (!listing) return null;
  const access = await decidePromptAccess(listing, viewerId);
  if (!access) return null;

  const revision = await db.promptRevision.findUnique({
    where: { id: access.revisionId },
    select: revisionSelect,
  });
  if (!revision) return null;

  const starred = access.listed ? await hasStarred(viewerId, listing.id) : false;
  const bodies = isUnlocked(access)
    ? await readPromptText(access, revision.variants.map((variant) => variant.id))
    : null;

  return toPromptDetail(
    listing,
    revision,
    {
      isOwner: access.isOwner,
      entitled: access.entitled,
      unlocked: isUnlocked(access),
      canStar: access.listed,
      starred,
    },
    bodies,
    cloudinaryCloudName(),
  );
});
