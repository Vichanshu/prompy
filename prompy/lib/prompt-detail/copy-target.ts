import type { PromptDetail } from "./types";

/** What a copy counts as: a listed prompt by id, the owner's own unlisted prompt without one, or nothing. */
export type CopyTarget = { promptId: string; part: "main" | "variant" | "example" } | "library" | null;

export function copyTarget(detail: PromptDetail, part: "main" | "variant" | "example"): CopyTarget {
  if (detail.status === "published" && detail.visibility === "public") return { promptId: detail.id, part };
  return detail.viewer.isOwner ? "library" : null;
}
