export type PromptType = "prompt" | "skill" | "workflow";
export type Access = "free" | "paid";
export type Visibility = "private" | "public";
export type PublicationStatus =
  | "draft"
  | "submitted"
  | "changes_requested"
  | "rejected"
  | "published"
  | "archived";

export type Hub = {
  slug: string;
  name: string;
  description: string;
  image: string;
};

export type Creator = {
  id: string;
  name: string;
  handle: string;
  bio: string;
  initials: string;
  official: boolean;
};

export type PromptBase = {
  id: string;
  slug: string;
  type: PromptType;
  title: string;
  description: string;
  hub: string;
  tags: string[];
  language: string;
  models: string[];
  creatorId: string;
  intendedUse: string;
  requirements: string;
  usageInstructions: string;
  limitations: string;
  attribution?: string;
  sampleInput?: string;
  exampleOutput: string;
  exampleModel?: string;
  exampleDate?: string;
  revision: number;
  exampleRevision: number;
  review: "unreviewed" | "tested";
  testedModel?: string;
  testedAt?: string;
  image: string;
};

// Paid listings intentionally have no promptText field. The backend must keep
// this shape for unauthenticated and unentitled responses.
export type FreePrompt = PromptBase & {
  access: "free";
  promptText: string;
  priceMinor?: never;
  lockedPreview?: never;
};

export type PaidPrompt = PromptBase & {
  access: "paid";
  priceMinor: number;
  lockedPreview: string;
  promptText?: never;
};

export type PublicPrompt = FreePrompt | PaidPrompt;

export type LocalPrompt = {
  id: string;
  title: string;
  description: string;
  promptText: string;
  hub: string;
  tags: string[];
  language: string;
  models: string[];
  access: Access;
  priceMinor: number | null;
  exampleInput: string;
  exampleOutput: string;
  exampleModel: string;
  usageInstructions: string;
  requirements: string;
  limitations: string;
  attribution: string;
  visibility: Visibility;
  status: PublicationStatus;
  revision: number;
  updatedAt: string;
};
