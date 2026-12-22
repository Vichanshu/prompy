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
  /** Taken down by staff (not just unlisted by its owner). */
  archivedByStaff?: boolean;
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
 * A paid prompt its owner unlisted (archived) stays readable to people who
 * bought it, at its approved version, while nobody else can find or open it.
 * The caller still checks the viewer's active entitlement. Staff takedowns
 * are not covered.
 */
export function keepsBuyerAccess(listing: ListingState & { access: Access }): boolean {
  return (
    listing.access === "paid" &&
    listing.status === "archived" &&
    !listing.archivedByStaff &&
    listing.publishedRevisionId !== null &&
    listing.publishedAt !== null
  );
}

/** What a viewer may read of a prompt's text. */
export type ReadLevel = "full" | "preview" | "none";

/**
 * Free prompts are read in full by anyone with an account, and in part (the
 * opening half, see guest-preview.ts) by a visitor without one. Paid prompt
 * text needs the owner or an active entitlement (a verified paid order),
 * checked on every request. A star, a price or a client flag never unlocks it.
 */
export function readLevel(input: {
  access: Access;
  ownerId: string | null;
  viewerId: string | null;
  hasActiveEntitlement: boolean;
}): ReadLevel {
  if (isOwner(input.ownerId, input.viewerId)) return "full";
  if (input.access === "free") return input.viewerId === null ? "preview" : "full";
  return input.viewerId !== null && input.hasActiveEntitlement ? "full" : "none";
}

/** True only for the whole text. A guest's preview is not "can read". */
export function canReadPromptText(input: {
  access: Access;
  ownerId: string | null;
  viewerId: string | null;
  hasActiveEntitlement: boolean;
}): boolean {
  return readLevel(input) === "full";
}
