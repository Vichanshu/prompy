import type { CollectionKind, CollectionTab } from "./tabs";

/** Banned accounts have no public profile; an expired ban no longer counts. */
export const isActivelyBanned = (
  user: { banned: boolean | null; banExpires: Date | null },
  now = new Date(),
) => Boolean(user.banned) && (!user.banExpires || user.banExpires > now);

/** Profile link for a byline, or null when there is no profile to open. */
export function authorHref(
  owner: { banned: boolean | null; banExpires: Date | null } | null | undefined,
  handle: string | null | undefined,
) {
  return owner && handle && !isActivelyBanned(owner) ? creatorHref(handle) : null;
}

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
