import type { Metadata } from "next";
import { pageMetadata } from "@/lib/seo/metadata";
import { promptLd, breadcrumbLd, type JsonLd } from "@/lib/seo/json-ld";
import type { PromptDetail } from "./types";

type Env = Record<string, string | undefined>;

/** Search engines read about 155 characters of a description. */
export const clip = (text: string, max: number): string => {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1).trimEnd()}…`;
};

const KIND = { prompt: "prompt", skill: "skill", workflow: "workflow" } as const;

/**
 * Page metadata for a prompt, built only from public listing fields and never
 * from versions, so prompt text cannot reach titles, descriptions, link
 * previews, structured data or search engines, even when the viewer may read it.
 * The sitemap, Open Graph image and JSON-LD follow the same rule.
 */
export function promptMetadata(
  detail: Pick<PromptDetail, "title" | "summary" | "slug" | "type" | "viewer" | "hub">,
  env: Env = process.env,
): Metadata {
  const kind = KIND[detail.type];
  const base = pageMetadata(
    {
      title: `${detail.title} · Prompy`,
      description: clip(detail.summary || `A ${kind} on Prompy: see the example output, then use it for your own work.`, 155),
      path: `/prompt/${detail.slug}`,
      type: "article",
    },
    env,
  );
  // Not publicly listed (a draft, or a buyer's view of an unlisted prompt): never indexed.
  return detail.viewer.canStar ? base : { ...base, robots: { index: false, follow: false } };
}

/** Structured data for a publicly listed prompt: the item and its breadcrumb. Public fields only. */
export function promptJsonLd(detail: PromptDetail, env: Env = process.env): JsonLd[] {
  return [
    promptLd(env, {
      slug: detail.slug,
      title: detail.title,
      summary: clip(detail.summary, 300),
      type: detail.type,
      free: detail.access === "free",
      tags: [...detail.tags, ...detail.aiTools].map((tag) => tag.name),
      hub: detail.hub?.name ?? null,
      language: detail.language,
      author: { name: detail.author.name, path: detail.author.href },
      starCount: detail.starCount,
    }),
    breadcrumbLd(env, [
      { name: "Explore", path: "/explore" },
      ...(detail.hub ? [{ name: detail.hub.name, path: `/hubs/${detail.hub.slug}` }] : []),
      { name: detail.title, path: `/prompt/${detail.slug}` },
    ]),
  ];
}
