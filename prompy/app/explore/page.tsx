import type { Metadata } from "next";
import { BrowsePage } from "@/components/browse-page";
import { parseBrowseParams } from "@/lib/discovery/query";

export const metadata: Metadata = { title: "Explore · Prompy" };

export default async function Explore({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return <BrowsePage basePath="/explore" query={parseBrowseParams(await searchParams)} />;
}
