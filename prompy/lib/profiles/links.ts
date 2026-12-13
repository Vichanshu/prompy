import type { CollectionKind, CollectionTab } from "./tabs";

/** Public profile URL. Handles are [a-z0-9_] only, but encode anyway. */
export const creatorHref = (handle: string) => `/creator/${encodeURIComponent(handle.toLowerCase())}`;

export function collectionHref(
  handle: string,
  kind: CollectionKind,
  options: { tab?: CollectionTab; cursor?: string | null } = {},
) {
  const params = new URLSearchParams();
  if (options.tab && options.tab !== "public") params.set("tab", options.tab);
  if (options.cursor) params.set("cursor", options.cursor);
  const query = params.toString();
  return `${creatorHref(handle)}/${kind}${query ? `?${query}` : ""}`;
}
