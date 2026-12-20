import type { Period } from "./rules";

/** The Trending page's address for a period, hub and page. Defaults are left out so each view has one address. */
export function trendingHref(options: { period?: Period; hub?: string; page?: number } = {}): string {
  const params = new URLSearchParams();
  if (options.period && options.period !== "week") params.set("period", options.period);
  if (options.hub) params.set("hub", options.hub);
  if (options.page && options.page > 1) params.set("page", String(options.page));
  const query = params.toString();
  return query ? `/trending?${query}` : "/trending";
}
