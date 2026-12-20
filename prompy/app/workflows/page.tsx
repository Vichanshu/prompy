import type { Metadata } from "next";
import { BrowsePage } from "@/components/browse-page";
import { parseBrowseParams } from "@/lib/discovery/query";

export const metadata: Metadata = { title: "Workflows · Prompy" };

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
