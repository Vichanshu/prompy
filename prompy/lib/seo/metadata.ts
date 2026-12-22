import type { Metadata } from "next";
import { indexable, SITE_NAME } from "./site";

type Env = Record<string, string | undefined>;

export type PageSeo = {
  /** The whole title as it should appear in results (the site name is added by the caller). */
  title: string;
  /** About 120 to 155 characters; shown under the title in results. */
  description: string;
  /** Site path of this page without filters, e.g. "/hubs/study": the canonical address. */
  path: string;
  /** "article" for a single prompt, "website" otherwise. */
  type?: "website" | "article";
  /** Keep this page out of search results even in production (search and filter views). */
  noindex?: boolean;
  keywords?: string[];
};

/**
 * Metadata for a page a visitor without an account can open: title,
 * description, canonical address, Open Graph and Twitter tags. The share
 * picture is the site's generated one (app/opengraph-image.tsx). A page is
 * indexable only in production and only when it does not opt out.
 */
export function pageMetadata(seo: PageSeo, env: Env = process.env): Metadata {
  const index = indexable(env) && !seo.noindex;
  return {
    title: { absolute: seo.title },
    description: seo.description,
    ...(seo.keywords?.length ? { keywords: seo.keywords } : {}),
    alternates: { canonical: seo.path },
    robots: index ? { index: true, follow: true } : { index: false, follow: true },
    openGraph: {
      title: seo.title,
      description: seo.description,
      url: seo.path,
      siteName: SITE_NAME,
      type: seo.type ?? "website",
      locale: "en_US",
    },
    twitter: { card: "summary_large_image", title: seo.title, description: seo.description },
  };
}

type SearchParams = Record<string, string | string[] | undefined>;

/**
 * A listing with a search, filter, sort or page in its address is a view of the
 * page, not a page of its own: it points at the plain address as canonical and
 * stays out of results, so the same prompts are not listed under a thousand
 * addresses.
 */
export const isFilteredView = (params: SearchParams): boolean =>
  Object.entries(params).some(([, value]) => (Array.isArray(value) ? value.length > 0 : value !== undefined && value !== ""));

export function listingMetadata(seo: PageSeo, params: SearchParams, env: Env = process.env): Metadata {
  return pageMetadata({ ...seo, noindex: seo.noindex || isFilteredView(params) }, env);
}
