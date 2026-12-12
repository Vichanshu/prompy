import { notFound } from "next/navigation";
import { BrowsePage } from "@/components/browse-page";
import { getHub } from "@/lib/catalog";
import type { CatalogFilters } from "@/lib/search";

export default async function HubPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  if (!getHub(slug)) notFound();
  const query = await searchParams;
  const filters: CatalogFilters = {};
  for (const key of [
    "q",
    "access",
    "model",
    "language",
    "type",
    "tag",
  ] as const) {
    const value = query[key];
    if (typeof value === "string") filters[key] = value;
  }
  return <BrowsePage filters={filters} fixedHub={slug} />;
}
