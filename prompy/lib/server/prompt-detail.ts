import "server-only";
import { cloudinaryCloudName } from "./cloudinary";
import { cache } from "react";
import { db } from "@/lib/db";
import { canReadPromptText, canViewListing, isOwner, isPubliclyListed } from "@/lib/prompt-detail/access";
import {
  listingSelect,
  revisionSelect,
  toPromptDetail,
  type ListingRow,
  type PromptBodies,
} from "@/lib/prompt-detail/serialize";
import type { PromptDetail } from "@/lib/prompt-detail/types";
import { serverEnv } from "./env";
import { hasStarred } from "./stars";

/**
 * The revision a viewer sees: the published one when the listing is public,
 * otherwise (owner viewing a draft or private prompt) the latest revision.
 */
async function revisionIdFor(listing: ListingRow): Promise<string | null> {
  if (isPubliclyListed(listing, serverEnv.showSampleContent)) return listing.publishedRevisionId;
  const latest = await db.promptRevision.findFirst({
    where: { promptId: listing.id },
    orderBy: { version: "desc" },
    select: { id: true },
  });
  return latest?.id ?? listing.publishedRevisionId;
}

/**
 * Purchases include later updates, so an active entitlement for the prompt
 * unlocks its current revision. Revoked entitlements (refunds) do not.
 */
async function hasActiveEntitlement(promptId: string, viewerId: string): Promise<boolean> {
  const count = await db.entitlement.count({
    where: { promptId, buyerId: viewerId, status: "active" },
  });
  return count > 0;
}

/** Prompt text for a revision and its variants. Call only after canReadPromptText. */
async function loadBodies(revisionId: string, variantIds: string[]): Promise<PromptBodies> {
  const [main, variants] = await Promise.all([
    db.promptRevisionBody.findUnique({ where: { revisionId }, select: { body: true } }),
    variantIds.length
      ? db.promptVariantBody.findMany({
          where: { variantId: { in: variantIds } },
          select: { variantId: true, body: true },
        })
      : Promise.resolve([]),
  ]);
  return {
    main: main?.body ?? null,
    variants: new Map(variants.map((row) => [row.variantId, row.body])),
  };
}

/**
 * The prompt details page and GET /api/prompts/:slug. Returns null when the
 * prompt does not exist or the viewer may not see it (callers answer 404).
 *
 * Access is decided here, on the server, before any prompt text is read:
 * for a locked paid prompt the body tables are never queried, so the text
 * cannot reach the page, its React payload, or an API response.
 * Deduplicated per request, so page metadata and the page share one lookup.
 */
export const getPromptDetail = cache(async function getPromptDetail(
  slug: string,
  viewerId: string | null,
): Promise<PromptDetail | null> {
  const listing = await db.prompt.findUnique({ where: { slug }, select: listingSelect });
  if (!listing || !canViewListing(listing, viewerId, serverEnv.showSampleContent)) return null;

  const revisionId = await revisionIdFor(listing);
  if (!revisionId) return null;
  const revision = await db.promptRevision.findUnique({
    where: { id: revisionId },
    select: revisionSelect,
  });
  if (!revision) return null;

  const owner = isOwner(listing.ownerId, viewerId);
  const entitled =
    listing.access === "paid" && viewerId !== null && !owner
      ? await hasActiveEntitlement(listing.id, viewerId)
      : false;
  const unlocked = canReadPromptText({
    access: listing.access,
    ownerId: listing.ownerId,
    viewerId,
    hasActiveEntitlement: entitled,
  });

  const canStar = isPubliclyListed(listing, serverEnv.showSampleContent);
  const starred = canStar ? await hasStarred(viewerId, listing.id) : false;

  const bodies = unlocked
    ? await loadBodies(revision.id, revision.variants.map((variant) => variant.id))
    : null;

  return toPromptDetail(listing, revision, { isOwner: owner, entitled, unlocked, canStar, starred }, bodies, cloudinaryCloudName());
});
