/**
 * Where the site lives and whether search engines may index it. Pure, so the
 * rules are unit tested. Only the production deployment is indexed: previews
 * and local runs always say no.
 */
type Env = Record<string, string | undefined>;

export const SITE_NAME = "Prompy";
export const DEFAULT_SITE_URL = "https://www.prompy.tech";

export const indexable = (env: Env) => env.VERCEL_ENV === "production";

export function siteUrl(env: Env): URL {
  const configured = env.BETTER_AUTH_URL;
  return new URL(env.VERCEL_ENV !== "preview" && configured && URL.canParse(configured) ? configured : DEFAULT_SITE_URL);
}

/** An absolute address for a site path, e.g. "/hubs/study". */
export const absoluteUrl = (env: Env, path: string): string => new URL(path, siteUrl(env)).href;
