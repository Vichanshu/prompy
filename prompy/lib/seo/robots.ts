import { absoluteUrl, indexable } from "./site";

type Env = Record<string, string | undefined>;

/** Areas that belong to a signed-in person, never shown to search engines. */
export const PRIVATE_PATHS = [
  "/api/",
  "/auth",
  "/dashboard",
  "/wallet",
  "/settings",
  "/create",
  "/checkout",
  "/me",
  "/library",
  "/practice",
] as const;

/**
 * Production lets crawlers read the public pages and points them at the
 * sitemap. Search and filter views are kept out of results by their own
 * noindex tag, which crawlers can only see if robots.txt lets them in.
 * Previews and local runs block everything.
 */
export function robotsRules(env: Env) {
  if (!indexable(env)) return { rules: { userAgent: "*", disallow: "/" } };
  return {
    rules: { userAgent: "*", allow: "/", disallow: [...PRIVATE_PATHS] },
    sitemap: absoluteUrl(env, "/sitemap.xml"),
    host: absoluteUrl(env, "/"),
  };
}
