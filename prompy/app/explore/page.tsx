import { BrowsePage } from "@/components/browse-page";
import type { CatalogFilters } from "@/lib/search";

export default async function Explore({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const filters: CatalogFilters = {};
  for (const key of [
    "q",
    "hub",
    "access",
    "model",
    "language",
    "type",
    "tag",
  ] as const) {
    const value = params[key];
    if (typeof value === "string") filters[key] = value;
  }
  return <BrowsePage filters={filters} />;
}
