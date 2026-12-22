import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { BrowsePage } from "@/components/browse-page";
import { isSlug, parseBrowseParams, tagHref, tagTitle } from "@/lib/discovery/query";
import { getPublicTag } from "@/lib/server/discovery";
import { TrackView } from "@/components/analytics/track-page";
import { listingMetadata } from "@/lib/seo/metadata";
import { JsonLdScript } from "@/components/seo/json-ld";
import { breadcrumbLd } from "@/lib/seo/json-ld";

type Params = { params: Promise<{ slug: string }> };

/**
 * A tag no visible prompt uses (unknown, or only in drafts) is a 404.
 * Cached per request: the metadata and the page share one lookup.
 */
const findTag = cache(async (slug: string) => (isSlug(slug) ? getPublicTag(slug) : null));

export async function generateMetadata({
  params,
  searchParams,
}: Params & { searchParams: Promise<Record<string, string | string[] | undefined>> }): Promise<Metadata> {
  const tag = await findTag((await params).slug);
  if (!tag) return { title: "Tag not found", robots: { index: false, follow: false } };
  return listingMetadata(
    {
      title: `${tagTitle(tag)} | Prompy`,
      description: `Free AI prompts ${tag.aiTool ? "that work with" : "tagged"} ${tag.name}. Browse examples and pick one that fits your task.`,
      path: `/tags/${tag.slug}`,
    },
    await searchParams,
  );
}

export default async function TagPage({
  params,
  searchParams,
}: Params & {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const tag = await findTag((await params).slug);
  if (!tag) notFound();
  return (
    <>
      <JsonLdScript
        data={breadcrumbLd(process.env, [
          { name: "Tags", path: "/tags" },
          { name: tag.name, path: tagHref(tag.slug) },
        ])}
      />
      <TrackView />
      <BrowsePage
        basePath={tagHref(tag.slug)}
        query={parseBrowseParams(await searchParams)}
        fixedTag={tag}
      />
    </>
  );
}
