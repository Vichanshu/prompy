/**
 * Which collections a profile has and which tabs a viewer may open. The
 * server calls canOpenTab before running any owner-only query.
 */
import type { PromptType } from "@/lib/domain";

export const COLLECTION_KINDS = ["prompts", "skills", "workflows"] as const;
export type CollectionKind = (typeof COLLECTION_KINDS)[number];

export const KIND_TYPE: Record<CollectionKind, PromptType> = {
  prompts: "prompt",
  skills: "skill",
  workflows: "workflow",
};

export const KIND_LABEL: Record<CollectionKind, { title: string; one: string; many: string }> = {
  prompts: { title: "Prompts", one: "prompt", many: "prompts" },
  skills: { title: "Skills", one: "skill", many: "skills" },
  workflows: { title: "Workflows", one: "workflow", many: "workflows" },
};

export const COLLECTION_TABS = ["public", "private", "purchased", "starred"] as const;
export type CollectionTab = (typeof COLLECTION_TABS)[number];

export const TAB_LABEL: Record<CollectionTab, string> = {
  public: "Public",
  private: "Private",
  purchased: "Purchased",
  starred: "Starred",
};

export const COLLECTION_PAGE_SIZE = 24;
export const TOP_PERFORMING_LIMIT = 6;

export function parseKind(value: unknown): CollectionKind | null {
  return typeof value === "string" && (COLLECTION_KINDS as readonly string[]).includes(value)
    ? (value as CollectionKind)
    : null;
}

/** Missing means the public tab; anything unknown is refused (null). */
export function parseTab(value: unknown): CollectionTab | null {
  if (value === undefined) return "public";
  return typeof value === "string" && (COLLECTION_TABS as readonly string[]).includes(value)
    ? (value as CollectionTab)
    : null;
}

/** Visitors see only public items; the owner sees every tab. */
export const canOpenTab = (tab: CollectionTab, isOwner: boolean) => tab === "public" || isOwner;

export const tabsFor = (isOwner: boolean): CollectionTab[] =>
  COLLECTION_TABS.filter((tab) => canOpenTab(tab, isOwner));
