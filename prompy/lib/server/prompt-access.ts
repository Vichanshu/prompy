import "server-only";
import { db } from "@/lib/db";
import {
  isOwner,
  isPubliclyListed,
  keepsBuyerAccess,
  readLevel,
  type ListingState,
} from "@/lib/prompt-detail/access";
import { guestPreview, type GuestPreview } from "@/lib/prompt-detail/guest-preview";
import type { PromptBodies, PromptPreviews } from "@/lib/prompt-detail/serialize";
import type { Access } from "@/lib/domain";
import { serverEnv } from "./env";

/**
 * The one place that decides who may read a prompt, for every reader in this
 * app (the details page and GET /api/prompts/:slug). The rules themselves are
 * pure functions in lib/prompt-detail/access.ts.
 *
 * - The viewer id must come from the verified session, never from the request.
 * - Access is checked on every call and never cached across requests, so a
 *   revoked entitlement locks the prompt on the next read.
 * - Any database error propagates and fails the request; nothing here falls
 *   back to "unlocked".
 * - Prompt text is read only through readPromptText, which takes an unlocked
 *   decision that only decidePromptAccess can create.
 *
 * Staff have no extra rights here: they read prompt text on the admin website
 * through the audited database function prompy_admin_read_revision_body
 * (issue 41), which the admin website calls with its own database role.
 */

export type ReadReason = "free" | "owner" | "entitled" | "locked" | "guest";

declare const unlockedBrand: unique symbol;

type DecisionBase = {
  /** The revision this viewer sees. */
  revisionId: string;
  isOwner: boolean;
  /** The viewer holds an active entitlement (a verified purchase). */
  entitled: boolean;
  /** Publicly listed, so it can be starred and found. */
  listed: boolean;
};

/** The viewer may read the prompt text of `revisionId`. */
export type UnlockedDecision = DecisionBase & {
  reason: Exclude<ReadReason, "locked">;
  readonly [unlockedBrand]: true;
};

/** The viewer sees the public listing only (a paid prompt they do not own or hold). */
export type LockedDecision = DecisionBase & { reason: "locked" };

/**
 * A visitor without an account on a free prompt: may read the opening half,
 * through readPromptPreview only. Everything else is as for a locked prompt.
 */
export type GuestDecision = DecisionBase & { reason: "guest" };

export type AccessDecision = UnlockedDecision | LockedDecision | GuestDecision;

export type AccessListing = ListingState & { id: string; access: Access };

/** One indexed lookup on entitlement_one_active_idx. */
export async function hasActiveEntitlement(userId: string, promptId: string): Promise<boolean> {
  const row = await db.entitlement.findFirst({
    where: { buyerId: userId, promptId, status: "active" },
    select: { id: true },
  });
  return row !== null;
}

/** The ids, of those given, the user holds an active entitlement for. One query. */
export async function activeEntitlementPromptIds(userId: string, promptIds: readonly string[]): Promise<Set<string>> {
  if (promptIds.length === 0) return new Set();
  const rows = await db.entitlement.findMany({
    where: { buyerId: userId, promptId: { in: [...new Set(promptIds)] }, status: "active" },
    select: { promptId: true },
  });
  return new Set(rows.map((row) => row.promptId));
}

/**
 * The revision a viewer of a visible listing sees: the published one when it
 * is publicly listed, otherwise (the owner viewing a draft or private prompt)
 * the latest revision.
 */
async function visibleRevisionId(listing: AccessListing, listed: boolean): Promise<string | null> {
  if (listed) return listing.publishedRevisionId;
  const latest = await db.promptRevision.findFirst({
    where: { promptId: listing.id },
    orderBy: { version: "desc" },
    select: { id: true },
  });
  return latest?.id ?? listing.publishedRevisionId;
}

function decision(base: DecisionBase, access: Access, ownerId: string | null, viewerId: string | null): AccessDecision {
  const level = readLevel({ access, ownerId, viewerId, hasActiveEntitlement: base.entitled });
  if (level === "none") return { ...base, reason: "locked" };
  if (level === "preview") return { ...base, reason: "guest" };
  const reason = access === "free" ? "free" : base.isOwner ? "owner" : "entitled";
  return { ...base, reason } as UnlockedDecision;
}

/**
 * Who may see this listing and read its text. Null means hidden: unknown,
 * private, unpublished, taken down or by a banned creator, which callers
 * answer with the same 404 so existence is not revealed. Free prompts and
 * owners need no entitlement lookup.
 */
export async function decidePromptAccess(
  listing: AccessListing,
  viewerId: string | null,
): Promise<AccessDecision | null> {
  const owner = isOwner(listing.ownerId, viewerId);
  const showSamples = serverEnv.showSampleContent;
  const listed = isPubliclyListed(listing, showSamples);

  // One reading of the clock (bans expire) decides both admission and which revision is shown.
  if (listed || owner) {
    const revisionId = await visibleRevisionId(listing, listed);
    if (!revisionId) return null;
    const entitled =
      listing.access === "paid" && viewerId !== null && !owner
        ? await hasActiveEntitlement(viewerId, listing.id)
        : false;
    return decision({ revisionId, isOwner: owner, entitled, listed }, listing.access, listing.ownerId, viewerId);
  }

  // Unlisted by its owner: a buyer still reads the approved version, never an update in progress.
  if (
    viewerId !== null &&
    keepsBuyerAccess(listing) &&
    listing.publishedRevisionId !== null &&
    (await hasActiveEntitlement(viewerId, listing.id))
  ) {
    return decision(
      { revisionId: listing.publishedRevisionId, isOwner: false, entitled: true, listed: false },
      listing.access,
      listing.ownerId,
      viewerId,
    );
  }
  return null;
}

export const isUnlocked = (access: AccessDecision): access is UnlockedDecision =>
  access.reason !== "locked" && access.reason !== "guest";

export const isGuest = (access: AccessDecision): access is GuestDecision => access.reason === "guest";

/**
 * Prompt text for the decided revision and the given variants of it. Takes
 * only an unlocked decision, so text cannot be read without the check above.
 * Variant ids that belong to another revision are ignored.
 */
export async function readPromptText(access: UnlockedDecision, variantIds: readonly string[]): Promise<PromptBodies> {
  const [main, variants] = await Promise.all([
    db.promptRevisionBody.findUnique({ where: { revisionId: access.revisionId }, select: { body: true } }),
    variantIds.length
      ? db.promptVariantBody.findMany({
          where: { variantId: { in: [...variantIds] }, variant: { revisionId: access.revisionId } },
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
 * The opening half of a free prompt for a visitor without an account. The cut
 * is made here, on the server, so the rest of the text never leaves it. Takes
 * only a guest decision, which only decidePromptAccess can create.
 */
export async function readPromptPreview(access: GuestDecision, variantIds: readonly string[]): Promise<PromptPreviews> {
  const [main, variants] = await Promise.all([
    db.promptRevisionBody.findUnique({ where: { revisionId: access.revisionId }, select: { body: true } }),
    variantIds.length
      ? db.promptVariantBody.findMany({
          where: { variantId: { in: [...variantIds] }, variant: { revisionId: access.revisionId } },
          select: { variantId: true, body: true },
        })
      : Promise.resolve([]),
  ]);
  const clip = (body: string | undefined | null): GuestPreview | null => (body ? guestPreview(body) : null);
  return {
    main: clip(main?.body),
    variants: new Map(variants.map((row) => [row.variantId, clip(row.body)] as const)),
  };
}
