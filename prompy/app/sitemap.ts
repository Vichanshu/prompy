import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { sitemapEntries } from "@/lib/seo/sitemap";
import { indexable } from "@/lib/seo/site";
import { loadSitemapSource } from "@/lib/server/sitemap-source";

/** Every public page, read fresh so a newly published prompt appears without a deploy. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();
  const empty = { prompts: [], hubs: [], tags: [], creators: [] };
  const source = indexable(process.env) ? await loadSitemapSource() : empty;
  return sitemapEntries(process.env, source);
}
