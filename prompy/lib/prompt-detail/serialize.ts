/**
 * Prisma query pieces and the response serializer for the prompt details
 * page. Free of database access so they can be unit tested;
 * lib/server/prompt-detail.ts runs them.
 *
 * Privacy rules enforced here:
 * - listingSelect and revisionSelect never touch prompt_revision_body or
 *   prompt_variant_body. Prompt text arrives only through `bodies`, which the
 *   server loads after the access check.
 * - toPromptDetail copies text into a version only when `unlocked` is true,
 *   so even a body passed by mistake is dropped for a locked prompt.
 */
import type { Prisma } from "@/lib/generated/prisma/client";
import { initials } from "@/lib/discovery/query";
import { authorProfileSelect, avatarView } from "@/lib/profiles/avatar";
import { authorHref } from "@/lib/profiles/links";
import type { TagLink } from "@/lib/discovery/types";
import type { GuestPreview } from "./guest-preview";
import { resolveOutputKind, safeHttpsUrl, siteInfo, stripCodeFence } from "./output";
import type { DetailExample, PromptDetail, PromptVersion } from "./types";

export const MAIN_VERSION = "main";

/** Listing columns: lifecycle, price and owner. No content. */
export const listingSelect = {
  id: true,
  slug: true,
  ownerId: true,
  type: true,
  visibility: true,
  status: true,
  access: true,
  priceMinor: true,
  currency: true,
  publishedRevisionId: true,
  publishedAt: true,
  starCount: true,
  isSeed: true,
  archivedByStaff: true,
  owner: {
    select: {
      name: true,
      banned: true,
      banExpires: true,
      profile: { select: authorProfileSelect },
    },
  },
} satisfies Prisma.PromptSelect;

/** Public revision metadata, variants and examples. Never add a body here. */
export const revisionSelect = {
  id: true,
  version: true,
  title: true,
  summary: true,
  language: true,
  intendedUse: true,
  requirements: true,
  usageInstructions: true,
  limitations: true,
  attribution: true,
  lockedPreview: true,
  bestModel: true,
  hub: { select: { slug: true, name: true, isActive: true } },
  tags: { select: { tag: { select: { slug: true, name: true, kind: true } } } },
  variants: {
    select: { id: true, modelName: true, position: true, isRecommended: true },
    orderBy: [{ position: "asc" }, { modelName: "asc" }],
  },
  examples: {
    select: {
      id: true,
      variantId: true,
      sampleInputLabel: true,
      sampleInput: true,
      output: true,
      outputKind: true,
      outputImageUrl: true,
      outputUrl: true,
      modelName: true,
      generatedOn: true,
    },
    orderBy: [{ position: "asc" }, { id: "asc" }],
  },
} satisfies Prisma.PromptRevisionSelect;

export type ListingRow = Prisma.PromptGetPayload<{ select: typeof listingSelect }>;
export type RevisionRow = Prisma.PromptRevisionGetPayload<{ select: typeof revisionSelect }>;

/** Prompt text loaded after the access check: the main body and each variant's body by id. */
export type PromptBodies = {
  main: string | null;
  variants: ReadonlyMap<string, string>;
};

/** A guest's clipped opening of each version (see guest-preview.ts), loaded only for a guest decision. */
export type PromptPreviews = {
  main: GuestPreview | null;
  variants: ReadonlyMap<string, GuestPreview | null>;
};

export type ViewerAccess = {
  isOwner: boolean;
  entitled: boolean;
  /** Result of canReadPromptText. */
  unlocked: boolean;
  /** A visitor without an account on a free prompt. Defaults to false. */
  guest?: boolean;
  /** Publicly listed here, so it can be starred. Defaults to false. */
  canStar?: boolean;
  /** The viewer has starred it. Defaults to false. */
  starred?: boolean;
  /** Viewable non-owned prompt that can be reported. Defaults to false. */
  canReport?: boolean;
  /** The viewer already has an open report on this prompt. Defaults to false. */
  hasOpenReport?: boolean;
};

function toExample(
  row: RevisionRow["examples"][number],
  hubSlug: string | null,
): DetailExample {
  const visitUrl = safeHttpsUrl(row.outputUrl);
  const imageUrl = safeHttpsUrl(row.outputImageUrl);
  const kind = resolveOutputKind({
    kind: row.outputKind,
    hubSlug,
    output: row.output,
    visitUrl,
    imageUrl,
  });
  return {
    id: row.id,
    kind,
    output: kind === "code" ? stripCodeFence(row.output) : row.output,
    sampleInputLabel: row.sampleInputLabel,
    sampleInput: row.sampleInput,
    imageUrl,
    visitUrl,
    site: kind === "website" ? siteInfo(visitUrl) : null,
    modelName: row.modelName,
    generatedOn: row.generatedOn ? row.generatedOn.toISOString().slice(0, 10) : null,
  };
}

function withText(
  base: Omit<PromptVersion, "locked" | "text" | "preview">,
  text: string | null | undefined,
  unlocked: boolean,
  preview?: GuestPreview | null,
): PromptVersion | null {
  if (!unlocked) return preview ? { ...base, locked: true, preview } : { ...base, locked: true };
  // An unlocked version without text cannot be shown or copied, so skip it.
  return text ? { ...base, locked: false, text } : null;
}

/**
 * The main body comes first unless a variant is marked recommended; the
 * recommended version is always first. Variants without examples show the
 * main prompt's examples, flagged so the page can say so.
 */
function buildVersions(
  revision: RevisionRow,
  access: ViewerAccess,
  bodies: PromptBodies | null,
  previews: PromptPreviews | null,
): PromptVersion[] {
  const hubSlug = revision.hub?.slug ?? null;
  const examples = revision.examples.map((row) => ({
    variantId: row.variantId,
    example: toExample(row, hubSlug),
  }));
  const mainExamples = examples.filter((e) => e.variantId === null).map((e) => e.example);
  const anyRecommended = revision.variants.some((variant) => variant.isRecommended);
  const unlocked = access.unlocked;

  const main = withText(
    {
      key: MAIN_VERSION,
      modelName: revision.bestModel,
      recommended: !anyRecommended && revision.bestModel !== null,
      examples: mainExamples,
      examplesFromMain: false,
    },
    bodies?.main,
    unlocked,
    previews?.main,
  );

  const variants = revision.variants.map((variant) => {
    const own = examples.filter((e) => e.variantId === variant.id).map((e) => e.example);
    return withText(
      {
        key: variant.id,
        modelName: variant.modelName,
        recommended: variant.isRecommended,
        examples: own.length ? own : mainExamples,
        examplesFromMain: own.length === 0 && mainExamples.length > 0,
      },
      bodies?.variants.get(variant.id),
      unlocked,
      previews?.variants.get(variant.id),
    );
  });

  const versions = [main, ...variants].filter((v): v is PromptVersion => v !== null);
  // Stable sort: recommended first, otherwise main then variant order.
  return versions.sort((a, b) => Number(b.recommended) - Number(a.recommended));
}

export function toPromptDetail(
  listing: ListingRow,
  revision: RevisionRow,
  access: ViewerAccess,
  bodies: PromptBodies | null,
  cloudName?: string,
  previews: PromptPreviews | null = null,
): PromptDetail {
  const profile = listing.owner?.profile;
  const name = profile?.displayName ?? listing.owner?.name ?? "Former Prompy creator";
  const tags = revision.tags.map(({ tag }) => tag);
  const byName = (a: TagLink, b: TagLink) => a.name.localeCompare(b.name);
  const links = (aiTool: boolean) =>
    tags
      .filter((tag) => (tag.kind === "ai_tool") === aiTool)
      .map(({ slug, name }) => ({ slug, name }))
      .sort(byName);
  const versions = buildVersions(revision, access, bodies, previews);
  const recommended = versions.find((version) => version.recommended);
  const paid = listing.access === "paid";

  return {
    id: listing.id,
    slug: listing.slug,
    type: listing.type,
    title: revision.title,
    summary: revision.summary,
    // A hidden hub has no page, so the details page does not link to it.
    hub: revision.hub?.isActive ? { slug: revision.hub.slug, name: revision.hub.name } : null,
    tags: links(false),
    aiTools: links(true),
    language: revision.language,
    access: listing.access,
    priceMinor: paid ? listing.priceMinor : null,
    currency: paid ? listing.currency : null,
    starCount: listing.starCount,
    revision: revision.version,
    revisionId: revision.id,
    visibility: listing.visibility,
    status: listing.status,
    isSample: listing.isSeed,
    author: {
      name,
      handle: profile?.handle ?? null,
      href: authorHref(listing.owner, profile?.handle),
      initials: initials(name),
      avatar: profile ? avatarView(profile, cloudName) : null,
      official: profile?.isOfficial ?? false,
    },
    bestModel: recommended?.modelName ?? null,
    about: {
      intendedUse: revision.intendedUse,
      requirements: revision.requirements,
      usageInstructions: revision.usageInstructions,
      limitations: revision.limitations,
      attribution: revision.attribution,
    },
    lockedPreview: paid ? revision.lockedPreview : null,
    locked: !access.unlocked,
    guest: access.guest ?? false,
    viewer: {
      isOwner: access.isOwner,
      entitled: access.entitled,
      canStar: access.canStar ?? false,
      starred: Boolean(access.canStar && access.starred),
      canReport: access.canReport ?? false,
      hasOpenReport: Boolean(access.canReport && access.hasOpenReport),
    },
    versions,
  };
}
