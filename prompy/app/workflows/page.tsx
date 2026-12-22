import { BrowsePage } from "@/components/browse-page";
import { parseBrowseParams } from "@/lib/discovery/query";
import type { Metadata } from "next";
import { WORKFLOWS_SEO } from "@/lib/seo/copy";
import { listingMetadata } from "@/lib/seo/metadata";

export async function generateMetadata({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }): Promise<Metadata> {
  return listingMetadata(WORKFLOWS_SEO, await searchParams);
}

export default async function Workflows({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <BrowsePage
      basePath="/workflows"
      query={parseBrowseParams(await searchParams)}
      fixedType="workflow"
    />
  );
}
