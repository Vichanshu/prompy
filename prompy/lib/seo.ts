/**
 * What search engines and link previews may see (issue #19). Only the pages a
 * guest can open are listed; prompts stay behind sign-in. Pure.
 */
export const PUBLIC_PAGES = ["/", "/privacy"] as const;

type Env = Record<string, string | undefined>;

/** Preview and local deployments are never indexed. */
export const indexable = (env: Env) => env.VERCEL_ENV === "production";

export function siteUrl(env: Env): URL {
  const configured = env.BETTER_AUTH_URL;
  return new URL(env.VERCEL_ENV !== "preview" && configured && URL.canParse(configured) ? configured : "https://www.prompy.tech");
}

export function robotsRules(env: Env) {
  if (!indexable(env)) return { rules: { userAgent: "*", disallow: "/" } };
  return {
    rules: { userAgent: "*", allow: ["/$", "/privacy$", "/opengraph-image", "/_next/"], disallow: "/" },
    sitemap: new URL("/sitemap.xml", siteUrl(env)).href,
  };
}

export const sitemapEntries = (env: Env) =>
  indexable(env) ? PUBLIC_PAGES.map((path) => ({ url: new URL(path, siteUrl(env)).href })) : [];
