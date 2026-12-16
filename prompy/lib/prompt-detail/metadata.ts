import type { Metadata } from "next";
import type { PromptDetail } from "./types";

/**
 * Page metadata for a prompt, built only from public listing fields and never
 * from versions, so prompt text cannot reach titles, descriptions, link
 * previews or search engines, even when the viewer may read it. A future
 * sitemap, feed, Open Graph image or JSON-LD should follow the same rule.
 */
export function promptMetadata(detail: Pick<PromptDetail, "title" | "summary" | "viewer">): Metadata {
  return {
    title: `${detail.title} · Prompy`,
    description: detail.summary,
    // Not publicly listed (a draft, or a buyer's view of an unlisted prompt): never indexed.
    ...(detail.viewer.canStar ? {} : { robots: { index: false, follow: false } }),
  };
}
