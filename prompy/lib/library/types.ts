import type { Access, PromptType, PublicationStatus, Visibility } from "@/lib/domain";

/**
 * The owner's own prompts, split into three lists. Every prompt is in exactly
 * one of them, decided by its status (and, for drafts, its visibility):
 * - private: private drafts that are not headed anywhere yet
 * - drafts: on the way to publishing (ready, in review, changes requested, not approved)
 * - published: live, or archived after being live
 */
export const LIBRARY_SCOPES = ["private", "drafts", "published"] as const;
export type LibraryScope = (typeof LIBRARY_SCOPES)[number];

export const SCOPE_LABEL: Record<LibraryScope, string> = {
  private: "Private",
  drafts: "Drafts",
  published: "Published",
};

/** The stage a prompt is at, as the owner sees it. */
export type LibraryStage =
  | "private"
  | "ready"
  | "in_review"
  | "changes_requested"
  | "not_approved"
  | "published"
  | "archived";

export const STAGE_LABEL: Record<LibraryStage, string> = {
  private: "Private",
  ready: "Ready to publish",
  in_review: "In review",
  changes_requested: "Changes requested",
  not_approved: "Not approved",
  published: "Published",
  archived: "Archived",
};

/** Maps the database state to a stage. Pure, so it is unit tested. */
export function stageOf(status: PublicationStatus, visibility: Visibility): LibraryStage {
  switch (status) {
    case "draft":
      return visibility === "public" ? "ready" : "private";
    case "submitted":
      return "in_review";
    case "changes_requested":
      return "changes_requested";
    case "rejected":
      return "not_approved";
    case "published":
      return "published";
    case "archived":
      return "archived";
  }
}

/** Which list a stage belongs to. */
export function scopeOfStage(stage: LibraryStage): LibraryScope {
  if (stage === "private") return "private";
  if (stage === "published" || stage === "archived") return "published";
  return "drafts";
}

/** What a prompt still needs before it can be marked ready to publish. */
export type MissingField = "summary" | "body" | "hub";

/** One row in the library. Titles and metadata only, never prompt text. */
export type LibraryItem = {
  id: string;
  slug: string;
  title: string;
  type: PromptType;
  access: Access;
  stage: LibraryStage;
  /** Hub name, or null when none is chosen. */
  hub: string | null;
  updatedAt: string;
  /** Has a revision the editor can open (editing or changes requested). */
  editable: boolean;
  /** Has a published revision the owner can open on its details page. */
  viewable: boolean;
  /** May be offered for deletion. The server re-checks orders and entitlements. */
  deletable: boolean;
  /** Only filled for private and ready drafts. Empty means it can be marked ready. */
  missing: MissingField[];
  /** Stars on a published item (0 for anything else). */
  stars: number;
};

export type LibraryPage = {
  items: LibraryItem[];
  /** Opaque cursor for the next (older) page, or null on the last page. */
  nextCursor: string | null;
};

export type LibraryCounts = Record<LibraryScope, number>;

/** How many of the owner's prompts are at each stage. */
export type StageCounts = Record<LibraryStage, number>;
