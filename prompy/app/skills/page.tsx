import { BrowsePage } from "@/components/browse-page";
import { parseBrowseParams } from "@/lib/discovery/query";
import type { Metadata } from "next";
import { SKILLS_SEO } from "@/lib/seo/copy";
import { listingMetadata } from "@/lib/seo/metadata";

export async function generateMetadata({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }): Promise<Metadata> {
  return listingMetadata(SKILLS_SEO, await searchParams);
}

export default async function Skills({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <BrowsePage
      basePath="/skills"
      query={parseBrowseParams(await searchParams)}
      fixedType="skill"
    />
  );
}
