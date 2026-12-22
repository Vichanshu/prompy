import { absoluteUrl, indexable } from "./site";

type Env = Record<string, string | undefined>;

export type SitemapSource = {
  prompts: { slug: string; updatedAt: Date }[];
  hubs: string[];
  tags: string[];
  creators: string[];
};

/** Pages with fixed addresses that a visitor without an account can open. */
// Collections are sample content and stay behind sign-in, so they are not listed.
export const STATIC_PAGES = ["/", "/explore", "/skills", "/workflows", "/hubs", "/tags", "/creators", "/trending", "/privacy"] as const;

/** One sitemap file may list at most 50,000 addresses. */
export const SITEMAP_LIMIT = 50_000;

/**
 * Every public address with the date it last changed when we know it. Empty
 * outside production, so previews never advertise themselves.
 */
export function sitemapEntries(env: Env, source: SitemapSource): { url: string; lastModified?: Date }[] {
  if (!indexable(env)) return [];
  const at = (path: string, lastModified?: Date) => ({ url: absoluteUrl(env, path), ...(lastModified ? { lastModified } : {}) });
  return [
    ...STATIC_PAGES.map((path) => at(path)),
    ...source.hubs.map((slug) => at(`/hubs/${slug}`)),
    ...source.tags.map((slug) => at(`/tags/${slug}`)),
    ...source.creators.map((handle) => at(`/creator/${handle}`)),
    ...source.prompts.map((prompt) => at(`/prompt/${prompt.slug}`, prompt.updatedAt)),
  ].slice(0, SITEMAP_LIMIT);
}
