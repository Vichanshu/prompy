/**
 * Who may see a listing, and who may read its prompt text. Pure functions, so
 * the rules are unit tested; lib/server/prompt-detail.ts applies them before
 * it reads any prompt body from the database.
 */
import type { Access, PublicationStatus, Visibility } from "@/lib/domain";
import { isActivelyBanned } from "@/lib/profiles/links";

export type ListingState = {
  ownerId: string | null;
  visibility: Visibility;
  status: PublicationStatus;
  publishedRevisionId: string | null;
  publishedAt: Date | null;
  isSeed: boolean;
  /** Null after the owner's account is deleted. */
  owner: { banned: boolean | null; banExpires: Date | null } | null;
};

/**
 * Public, published, (for seeded samples) allowed in this deployment, and not
 * by a banned creator. Same rule as publicPromptWhere in lib/discovery/listing.
 */
export function isPubliclyListed(listing: ListingState, showSamples: boolean, now = new Date()): boolean {
  return (
    listing.visibility === "public" &&
    listing.status === "published" &&
    listing.publishedRevisionId !== null &&
    listing.publishedAt !== null &&
    (showSamples || !listing.isSeed) &&
    !(listing.owner !== null && isActivelyBanned(listing.owner, now))
  );
}

export function isOwner(ownerId: string | null, viewerId: string | null): boolean {
  return ownerId !== null && viewerId !== null && ownerId === viewerId;
}

/**
 * Private, draft and archived listings are visible to their owner only.
 * Everyone else gets "not found", so the listing's existence is not revealed.
 */
export function canViewListing(
  listing: ListingState,
  viewerId: string | null,
  showSamples: boolean,
): boolean {
  return isPubliclyListed(listing, showSamples) || isOwner(listing.ownerId, viewerId);
}

/**
 * Free prompts are readable by anyone who can see the listing. Paid prompt
 * text needs the owner or an active entitlement (a verified paid order),
 * checked on every request. A star, a price or a client flag never unlocks it.
 */
export function canReadPromptText(input: {
  access: Access;
  ownerId: string | null;
  viewerId: string | null;
  hasActiveEntitlement: boolean;
}): boolean {
  if (input.access === "free") return true;
  if (isOwner(input.ownerId, input.viewerId)) return true;
  return input.viewerId !== null && input.hasActiveEntitlement;
}
