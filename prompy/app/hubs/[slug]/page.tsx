import { notFound } from "next/navigation";
import { TrackView } from "@/components/analytics/track-page";
import { BrowsePage } from "@/components/browse-page";
import { parseBrowseParams } from "@/lib/discovery/query";
import { getHub } from "@/lib/server/discovery";
import type { Metadata } from "next";
import { clip } from "@/lib/prompt-detail/metadata";
import { listingMetadata } from "@/lib/seo/metadata";
import { JsonLdScript } from "@/components/seo/json-ld";
import { breadcrumbLd } from "@/lib/seo/json-ld";

type HubParams = { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params, searchParams }: HubParams): Promise<Metadata> {
  const hub = await getHub((await params).slug);
  if (!hub) return { title: "Hub not found", robots: { index: false, follow: false } };
  return listingMetadata(
    {
      title: `${hub.name}: free AI prompts and skills | Prompy`,
      description: clip(hub.description || `Useful AI prompts and skills for ${hub.name.toLowerCase()}, with example output for each.`, 155),
      path: `/hubs/${hub.slug}`,
    },
    await searchParams,
  );
}

export default async function HubPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  const hub = await getHub(slug);
  if (!hub) notFound();
  return (
    <>
      <JsonLdScript
        data={breadcrumbLd(process.env, [
          { name: "Hubs", path: "/hubs" },
          { name: hub.name, path: `/hubs/${hub.slug}` },
        ])}
      />
      <TrackView hubId={hub.id} />
      <BrowsePage
        basePath={`/hubs/${hub.slug}`}
        query={parseBrowseParams(await searchParams)}
        fixedHub={hub}
      />
    </>
  );
}
