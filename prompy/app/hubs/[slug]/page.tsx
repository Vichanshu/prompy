import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TrackView } from "@/components/analytics/track-page";
import { BrowsePage } from "@/components/browse-page";
import { parseBrowseParams } from "@/lib/discovery/query";
import { getHub } from "@/lib/server/discovery";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const hub = await getHub((await params).slug);
  return hub ? { title: `${hub.name} · Prompy`, description: hub.description } : {};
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
      <TrackView hubId={hub.id} />
      <BrowsePage
        basePath={`/hubs/${hub.slug}`}
        query={parseBrowseParams(await searchParams)}
        fixedHub={hub}
      />
    </>
  );
}
