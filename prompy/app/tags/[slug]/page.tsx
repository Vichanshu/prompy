import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { BrowsePage } from "@/components/browse-page";
import { isSlug, parseBrowseParams, tagHref, tagTitle } from "@/lib/discovery/query";
import { getPublicTag } from "@/lib/server/discovery";
import { TrackView } from "@/components/analytics/track-page";

type Params = { params: Promise<{ slug: string }> };

/**
 * A tag no visible prompt uses (unknown, or only in drafts) is a 404.
 * Cached per request: the metadata and the page share one lookup.
 */
const findTag = cache(async (slug: string) => (isSlug(slug) ? getPublicTag(slug) : null));

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const tag = await findTag((await params).slug);
  return { title: tag ? tagTitle(tag) : "Tag not found" };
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
      <TrackView />
      <BrowsePage
        basePath={tagHref(tag.slug)}
        query={parseBrowseParams(await searchParams)}
        fixedTag={tag}
      />
    </>
  );
}
