import type { Metadata } from "next";
import { BrowsePage } from "@/components/browse-page";
import { parseBrowseParams } from "@/lib/discovery/query";

export const metadata: Metadata = { title: "Skills · Prompy" };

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
