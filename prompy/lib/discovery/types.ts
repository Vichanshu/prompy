import type { Access, PromptType } from "@/lib/domain";
import type { TrustLevel } from "@/lib/trust";
import type { AvatarView } from "@/lib/profiles/avatar";

/**
 * Everything a discovery card shows. Built only from public listing metadata:
 * there is deliberately no field for prompt text, so a card can never carry a
 * paid prompt's locked body.
 */
export type PromptCardData = {
  id: string;
  slug: string;
  type: PromptType;
  title: string;
  summary: string;
  hub: { slug: string; name: string; image: string } | null;
  /** Image of what the prompt produces; a demo output while prompts have none (lib/discovery/output-image). */
  outputImage: string;
  tags: TagLink[];
  access: Access;
  /** Minor units (paise). Null when free. */
  priceMinor: number | null;
  currency: string | null;
  /** Real count from star rows, or null when no count is available (samples from the mock catalog). */
  starCount: number | null;
  /**
   * Whether the signed-in viewer starred it. Filled in per request by
   * withViewerStars (lib/server/stars); absent on cards that cannot be starred.
   */
  starred?: boolean;
  author: {
    handle: string | null;
    /** Profile link, or null for sample-catalog cards and deleted creators. */
    href: string | null;
    name: string;
    initials: string;
    /** The creator's avatar, or null for sample-catalog cards and deleted creators. */
    avatar: AvatarView | null;
    official: boolean;
  };
  /** Community, Reviewed or Tested, from real records; absent for a sample with none. */
  trust?: TrustLevel | null;
  /** Synthetic demo content; always labelled on the card. */
  isSample: boolean;
};

/** A tag as shown on cards and pages: its name and the slug its page uses. */
export type TagLink = { slug: string; name: string };

/** A tag with the number of visible published prompts that use it. */
export type TagSummary = TagLink & {
  /** AI tools ("Works with") are listed apart from topic tags. */
  aiTool: boolean;
  promptCount: number;
};

export type HubSummary = {
  slug: string;
  name: string;
  description: string;
  image: string;
  imagePosition?: string;
  /** Published public prompts in this hub that the viewer can see. */
  promptCount: number;
};

export type BrowseFilterOptions = {
  tags: { slug: string; name: string }[];
  aiTools: { slug: string; name: string }[];
  languages: string[];
};

/** Why a search ran on keywords only. Never names a model or provider. */
export type SearchFallbackReason = "not_configured" | "disabled" | "unavailable" | "rate_limited";

/** How a search with a query was answered. */
export type SearchInfo = {
  mode: "hybrid" | "keyword";
  /** Set when mode is "keyword". */
  fallbackReason: SearchFallbackReason | null;
  /** Matching prompts not yet indexed for meaning (still found by keywords). */
  unindexed: number;
  /** True when the result list reached the cap (MAX_SEARCH_RESULTS). */
  capped: boolean;
};

export type BrowsePageData = {
  prompts: PromptCardData[];
  /** Total matching prompts, for the result count. */
  total: number;
  /** Cursor for the next page, or null on the last page. */
  nextCursor: string | null;
  /** Cursor for the previous page, or null on the first page. */
  prevCursor: string | null;
  /** True when the requested page is not the first one. */
  hasPrevious: boolean;
  /** Present only for searches with a query. */
  search?: SearchInfo;
};

export type { Access, PromptType };
