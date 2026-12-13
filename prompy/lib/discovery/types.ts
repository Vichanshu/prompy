import type { Access, PromptType } from "@/lib/domain";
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
  tags: TagLink[];
  access: Access;
  /** Minor units (paise). Null when free. */
  priceMinor: number | null;
  currency: string | null;
  /** Real count from star rows, or null when no count is available (samples from the mock catalog). */
  starCount: number | null;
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
};

export type { Access, PromptType };
