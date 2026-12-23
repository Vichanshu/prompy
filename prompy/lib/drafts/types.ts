import type { Access } from "@/lib/domain";
import type { LibraryStage, MissingField, ReviewNote } from "@/lib/library/types";
import type { OutputKind } from "@/lib/prompt-detail/types";

/**
 * A draft as the editor and the API see it: plain strings and arrays, the
 * same shape in both directions. Price is whole rupees as typed.
 */
export type DraftFields = {
  title: string;
  summary: string;
  /** Hub slug, or "" for none. */
  hub: string;
  /** BCP 47 language code. */
  language: string;
  /** Topic tags, by display name. */
  tags: string[];
  /** AI tool names the prompt is meant for. */
  aiTools: string[];
  /** The full prompt text. Only ever sent to its owner. */
  body: string;
  usageInstructions: string;
  requirements: string;
  limitations: string;
  attribution: string;
  /** Paid prompts: the public teaser everyone sees before buying. */
  preview: string;
  /** Identity of the single example being edited; empty creates one. */
  exampleId: string;
  exampleInput: string;
  exampleOutput: string;
  /** Public screenshot used in the example and on discovery cards. */
  exampleImageUrl: string;
  /** Public link to the output or its demo. */
  exampleUrl: string;
  /** Empty lets the detail page infer how to display the example. */
  exampleKind: OutputKind | "";
  /** AI tool or model that produced the example, if any. */
  exampleModel: string;
  access: Access;
  /** Whole rupees as typed; only meaningful when access is "paid". */
  price: string;
};

/** Where the open version is in the publishing workflow, as the editor shows it. */
export type DraftWorkflow = {
  stage: LibraryStage;
  /** The version the editor shows. Workflow actions send it back. */
  revisionId: string;
  /** "submitted" means it is in review and read-only. */
  revisionState: "editing" | "submitted" | "changes_requested";
  /** An update of a published prompt (the live version stays up). */
  isUpdate: boolean;
  /** The live version is on sale as paid, whatever this update proposes. */
  livePaid: boolean;
  /** Taken down by staff: read-only; an open update can only be withdrawn or discarded. */
  takenDown: boolean;
  /** The reviewer's note when changes were requested. */
  note: ReviewNote | null;
  /** What is still needed before it can be submitted. */
  missing: MissingField[];
};

/** A saved draft: its fields plus identity, timestamps and workflow state. */
export type DraftRecord = {
  id: string;
  slug: string;
  updatedAt: string;
  workflow: DraftWorkflow;
  fields: DraftFields;
};

/** One line in the "Your drafts" list. No prompt text. */
export type DraftSummary = {
  id: string;
  title: string;
  access: Access;
  updatedAt: string;
};

export const EMPTY_DRAFT: DraftFields = {
  title: "",
  summary: "",
  hub: "",
  language: "en",
  tags: [],
  aiTools: [],
  body: "",
  usageInstructions: "",
  requirements: "",
  limitations: "",
  attribution: "",
  preview: "",
  exampleId: "",
  exampleInput: "",
  exampleOutput: "",
  exampleImageUrl: "",
  exampleUrl: "",
  exampleKind: "",
  exampleModel: "",
  access: "free",
  price: "",
};
