import type { Access, PromptType } from "@/lib/domain";

/** The three lists on the library page. */
export const LIBRARY_SCOPES = ["private", "ready", "published"] as const;
export type LibraryScope = (typeof LIBRARY_SCOPES)[number];

export const SCOPE_LABEL: Record<LibraryScope, string> = {
  private: "Private",
  ready: "Ready to publish",
  published: "Published",
};

/** What a prompt still needs before it can be marked ready to publish. */
export type MissingField = "summary" | "body" | "hub";

/** One row in the library. Titles and metadata only, never prompt text. */
export type LibraryItem = {
  id: string;
  slug: string;
  title: string;
  type: PromptType;
  access: Access;
  /** Hub name, or null when none is chosen. */
  hub: string | null;
  updatedAt: string;
  /** Empty means the prompt can be marked ready. Always empty for published items. */
  missing: MissingField[];
};

export type LibraryPage = {
  items: LibraryItem[];
  /** Opaque cursor for the next (older) page, or null on the last page. */
  nextCursor: string | null;
};

export type LibraryCounts = Record<LibraryScope, number>;
