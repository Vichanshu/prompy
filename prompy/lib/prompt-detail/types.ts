import type { Access, PromptType, PublicationStatus, Visibility } from "@/lib/domain";
import type { AvatarView } from "@/lib/profiles/avatar";
import type { TagLink } from "@/lib/discovery/types";
import type { GuestPreview } from "./guest-preview";

/** How an example's output is presented. Add a kind here and a renderer in components/prompt-detail/outputs. */
export const OUTPUT_KINDS = ["text", "code", "image", "website"] as const;
export type OutputKind = (typeof OUTPUT_KINDS)[number];

/** A site shown as an icon card when a website output has no screenshot. */
export type SiteInfo = {
  host: string;
  /** The site's own favicon. The card falls back to a generic icon if it fails to load. */
  iconUrl: string;
};

/** A saved example run. Always public, even for paid prompts. */
export type DetailExample = {
  id: string;
  kind: OutputKind;
  output: string;
  sampleInputLabel: string | null;
  sampleInput: string | null;
  /** https image of the output, or null. */
  imageUrl: string | null;
  /** https link for the "Visit output" button, or null (then no button). */
  visitUrl: string | null;
  site: SiteInfo | null;
  modelName: string | null;
  /** ISO date (YYYY-MM-DD) or null. */
  generatedOn: string | null;
};

type VersionBase = {
  /** "main" for the revision's own body, otherwise the variant id. */
  key: string;
  /** Null when the creator did not name a model for the main prompt. */
  modelName: string | null;
  recommended: boolean;
  examples: DetailExample[];
  /** True when this version has no examples of its own and shows the main prompt's. */
  examplesFromMain: boolean;
};

/**
 * One model version of the prompt. A locked version has no text field at all,
 * so locked prompt text cannot be put into this shape by mistake. A visitor
 * without an account gets `preview`, the opening half already cut on the server.
 */
export type PromptVersion =
  | (VersionBase & { locked: false; text: string; preview?: never })
  | (VersionBase & { locked: true; text?: never; preview?: GuestPreview });

export type DetailAuthor = {
  name: string;
  handle: string | null;
  /** Profile link, or null for a deleted or banned creator. */
  href: string | null;
  initials: string;
  /** Null for a deleted creator. */
  avatar: AvatarView | null;
  official: boolean;
};

/** Everything the prompt details page and GET /api/prompts/:slug return. */
export type PromptDetail = {
  id: string;
  slug: string;
  type: PromptType;
  title: string;
  summary: string;
  hub: { slug: string; name: string } | null;
  tags: TagLink[];
  /** Tools the prompt is tagged as working with. */
  aiTools: TagLink[];
  language: string;
  access: Access;
  /** Minor units (paise). Null when free. */
  priceMinor: number | null;
  currency: string | null;
  starCount: number;
  revision: number;
  /** UUID of the revision currently shown to the viewer. */
  revisionId: string;
  visibility: Visibility;
  status: PublicationStatus;
  isSample: boolean;
  author: DetailAuthor;
  /** The model the recommended version works best with, or null. */
  bestModel: string | null;
  about: {
    intendedUse: string;
    requirements: string;
    usageInstructions: string;
    limitations: string;
    attribution: string | null;
  };
  /** Public teaser shown on the lock card. Null for free prompts. */
  lockedPreview: string | null;
  /** True when the viewer may not read the whole prompt text. */
  locked: boolean;
  /** True for a visitor without an account on a free prompt: each version carries the opening half. */
  guest: boolean;
  /**
   * `canStar`: publicly listed, so the star button shows (otherwise a
   * read-only count). `starred`: the viewer starred it.
   * `canReport`: viewable non-owned prompt (publicly listed or owner-archived
   * paid prompt the viewer holds an entitlement for). `hasOpenReport`: the
   * viewer already has an open report on this listing.
   */
  viewer: {
    isOwner: boolean;
    entitled: boolean;
    canStar: boolean;
    starred: boolean;
    canReport: boolean;
    hasOpenReport: boolean;
  };
  /** Recommended version first. Empty only if an unlocked revision has no text. */
  versions: PromptVersion[];
};
