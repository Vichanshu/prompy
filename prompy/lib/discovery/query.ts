/**
 * Parsing and validation for browse URLs (?hub=&type=&sort=&cursor=...).
 * Pure functions with no database access, shared by pages and API routes.
 */
import { decodeSearchCursor, type SearchCursor } from "@/lib/search/cursor";
import { cleanQuery } from "@/lib/search/text";

export const PAGE_SIZE = 24;
export const MAX_QUERY_LENGTH = 100;
/** Tags one listing can combine; a prompt must have all of them. */
export const MAX_TAGS = 3;
/** Longest slug the browse URLs accept (the database allows 60 for hubs, 80 for tags). */
export const MAX_SLUG_LENGTH = 80;

export const SORTS = ["relevance", "newest", "stars"] as const;
export type BrowseSort = (typeof SORTS)[number];
/** Sorts that page by keyset. "relevance" exists only with a search query. */
export type ListingSort = Exclude<BrowseSort, "relevance">;

export const SORT_LABELS: Record<BrowseSort, string> = {
  relevance: "Best match",
  newest: "Newest",
  stars: "Most starred",
};

/** The sort used when the URL names none: best match for a search, else newest. */
export const defaultSort = (filters: { q?: string }): BrowseSort =>
  filters.q ? "relevance" : "newest";

/** Highest "max price" filter accepted, in whole rupees. */
export const MAX_PRICE_FILTER = 100_000;

const TYPES = ["prompt", "skill", "workflow"] as const;
const ACCESS = ["free", "paid"] as const;

export type BrowseFilters = {
  q?: string;
  hub?: string;
  type?: (typeof TYPES)[number];
  access?: (typeof ACCESS)[number];
  /** Tag slugs, all required. Written to the URL as repeated `tag` values. */
  tags?: string[];
  tool?: string;
  language?: string;
  /** Highest price in whole rupees; free prompts always pass. URL: `max_price`. */
  maxPrice?: number;
};

export type BrowseCursor = {
  sort: ListingSort;
  /** "after" pages forward, "before" pages back. */
  direction: "after" | "before";
  /** Sort key of the boundary row: ISO date for newest, star count for stars. */
  key: string | number;
  id: string;
};

export type BrowseQuery = {
  filters: BrowseFilters;
  sort: BrowseSort;
  /** Keyset cursor for listings without a search query. */
  cursor: BrowseCursor | null;
  /** Page token for search results (a query is present). */
  searchCursor: SearchCursor | null;
};

type RawParams =
  | URLSearchParams
  | Record<string, string | string[] | undefined>;

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const LANGUAGE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function readParam(params: RawParams, key: string): string | undefined {
  const value =
    params instanceof URLSearchParams ? params.get(key) : params[key];
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

const oneOf = <T extends string>(
  value: string | undefined,
  allowed: readonly T[],
): T | undefined =>
  value && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : undefined;

export const isSlug = (value: unknown): value is string =>
  typeof value === "string" && value.length <= MAX_SLUG_LENGTH && SLUG.test(value);

const slug = (value: string | undefined) => (isSlug(value) ? value : undefined);

/**
 * Every value of a repeatable parameter. Only the first few are looked at, so
 * a URL with thousands of repeats costs nothing extra.
 */
function readAll(params: RawParams, key: string, max: number): string[] {
  const raw = params instanceof URLSearchParams ? params.getAll(key) : params[key];
  const list = Array.isArray(raw) ? raw : raw === undefined ? [] : [raw];
  return list
    .slice(0, max)
    .filter((value): value is string => typeof value === "string")
    .map((value) => value.trim())
    .filter(Boolean);
}

/** Valid, distinct tag slugs in the order given, at most MAX_TAGS. */
export function cleanTags(values: readonly unknown[]): string[] {
  const tags: string[] = [];
  for (const value of values) {
    if (isSlug(value) && !tags.includes(value)) tags.push(value);
    if (tags.length === MAX_TAGS) break;
  }
  return tags;
}

/**
 * Reads browse parameters from a URL. Anything unknown or malformed is
 * dropped rather than rejected, so an old or hand-edited link still shows
 * results.
 */
export function parseBrowseParams(params: RawParams): BrowseQuery {
  const rawQ = readParam(params, "q");
  const q = rawQ ? cleanQuery(rawQ, MAX_QUERY_LENGTH) : undefined;
  const language = readParam(params, "language");
  const filters: BrowseFilters = {
    q: q || undefined,
    hub: slug(readParam(params, "hub")),
    type: oneOf(readParam(params, "type"), TYPES),
    access: oneOf(readParam(params, "access"), ACCESS),
    tags: cleanTags(readAll(params, "tag", MAX_TAGS * 4)),
    tool: slug(readParam(params, "tool")),
    language: language && LANGUAGE.test(language) ? language : undefined,
    maxPrice: parseMaxPrice(readParam(params, "max_price")),
  };
  if (!filters.tags?.length) delete filters.tags;
  for (const key of Object.keys(filters) as (keyof BrowseFilters)[]) {
    if (filters[key] === undefined) delete filters[key];
  }
  const requested = oneOf(readParam(params, "sort"), SORTS);
  // Best match needs a query; without one it falls back to newest.
  const sort =
    requested && (requested !== "relevance" || filters.q) ? requested : defaultSort(filters);
  const rawCursor = readParam(params, "cursor");
  if (filters.q) {
    return {
      filters,
      sort,
      cursor: null,
      searchCursor: decodeSearchCursor(rawCursor),
    };
  }
  const cursor = decodeCursor(rawCursor);
  // A cursor from another sort order points at the wrong place: start over.
  return { filters, sort, cursor: cursor?.sort === sort ? cursor : null, searchCursor: null };
}

/** Whole rupees from 1 to MAX_PRICE_FILTER; anything else means no limit. */
function parseMaxPrice(value: string | undefined): number | undefined {
  if (!value || !/^\d{1,6}$/.test(value)) return undefined;
  const rupees = Number(value);
  return rupees >= 1 && rupees <= MAX_PRICE_FILTER ? rupees : undefined;
}

const toBase64Url = (text: string) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(text)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

const fromBase64Url = (value: string) => {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64);
  return new TextDecoder().decode(
    Uint8Array.from(binary, (char) => char.charCodeAt(0)),
  );
};

export function encodeCursor(cursor: BrowseCursor): string {
  return toBase64Url(
    JSON.stringify([
      cursor.sort === "stars" ? "s" : "n",
      cursor.direction === "before" ? "b" : "a",
      cursor.key,
      cursor.id,
    ]),
  );
}

/** Returns null for anything that is not a cursor this module produced. */
export function decodeCursor(value: string | undefined): BrowseCursor | null {
  if (!value || value.length > 200 || !/^[A-Za-z0-9_-]+$/.test(value)) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(fromBase64Url(value));
    if (!Array.isArray(parsed) || parsed.length !== 4) return null;
    const [sortCode, directionCode, key, id] = parsed;
    if (sortCode !== "n" && sortCode !== "s") return null;
    if (directionCode !== "a" && directionCode !== "b") return null;
    if (typeof id !== "string" || !UUID.test(id)) return null;
    const sort: ListingSort = sortCode === "s" ? "stars" : "newest";
    if (sort === "stars") {
      if (typeof key !== "number" || !Number.isSafeInteger(key) || key < 0) {
        return null;
      }
    } else if (
      typeof key !== "string" ||
      key.length > 40 ||
      Number.isNaN(Date.parse(key))
    ) {
      return null;
    }
    return {
      sort,
      direction: directionCode === "b" ? "before" : "after",
      key,
      id,
    };
  } catch {
    return null;
  }
}

export type BrowseOverrides = Partial<
  Record<Exclude<keyof BrowseFilters, "tags" | "maxPrice"> | "sort" | "cursor", string | undefined>
> & { tags?: string[]; maxPrice?: number | undefined };

/** URL parameter names that differ from the filter's field name. */
const PARAM_NAMES: Partial<Record<keyof BrowseFilters, string>> = { maxPrice: "max_price" };

/**
 * Builds a browse URL from the current filters, overriding some values.
 * Undefined or empty values are left out; tags become repeated `tag` values.
 * The sort is written only when it differs from the default for the result
 * (best match with a query, newest without).
 */
export function browseHref(
  basePath: string,
  query: { filters: BrowseFilters; sort: BrowseSort },
  overrides: BrowseOverrides = {},
): string {
  const params = new URLSearchParams();
  const { sort: sortOverride, cursor, ...filterOverrides } = overrides;
  const merged: BrowseFilters = { ...query.filters, ...filterOverrides } as BrowseFilters;
  const { tags, ...rest } = merged;
  for (const [key, value] of Object.entries(rest)) {
    if (value === undefined || value === "") continue;
    params.set(PARAM_NAMES[key as keyof BrowseFilters] ?? key, String(value));
  }
  for (const tag of tags ?? []) params.append("tag", tag);
  let sort = (sortOverride ?? query.sort) as BrowseSort;
  // Removing the query also removes best match, which needs one.
  if (sort === "relevance" && !merged.q) sort = "newest";
  if (sort !== defaultSort(merged)) params.set("sort", sort);
  if (cursor) params.set("cursor", cursor);
  const search = params.toString();
  return search ? `${basePath}?${search}` : basePath;
}

/** The filters with one more tag (ignored when already there or full). */
export function addTag(filters: BrowseFilters, slug: string): string[] {
  return cleanTags([...(filters.tags ?? []), slug]);
}

/** The filters' tags without this one. */
export const removeTag = (filters: BrowseFilters, slug: string): string[] =>
  (filters.tags ?? []).filter((tag) => tag !== slug);

/** The page listing prompts with this tag. */
export const tagHref = (slug: string) => `/tags/${encodeURIComponent(slug)}`;

/** How a tag is named in headings and chips: #topic, or an AI tool's plain name. */
export const tagTitle = (tag: { name: string; aiTool?: boolean }) =>
  tag.aiTool ? tag.name : `#${tag.name}`;

/** "en" -> "English"; unknown codes are shown as they are. */
export function languageName(code: string): string {
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}

export function initials(name: string): string {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]!.toUpperCase())
    .join("");
  return letters || "P";
}
