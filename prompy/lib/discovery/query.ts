/**
 * Parsing and validation for browse URLs (?hub=&type=&sort=&cursor=...).
 * Pure functions with no database access, shared by pages and API routes.
 */

export const PAGE_SIZE = 24;
export const MAX_QUERY_LENGTH = 100;
/** Tags one listing can combine; a prompt must have all of them. */
export const MAX_TAGS = 3;
/** Longest slug the browse URLs accept (the database allows 60 for hubs, 80 for tags). */
export const MAX_SLUG_LENGTH = 80;

export const SORTS = ["newest", "stars"] as const;
export type BrowseSort = (typeof SORTS)[number];

export const SORT_LABELS: Record<BrowseSort, string> = {
  newest: "Newest",
  stars: "Most starred",
};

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
};

export type BrowseCursor = {
  sort: BrowseSort;
  /** "after" pages forward, "before" pages back. */
  direction: "after" | "before";
  /** Sort key of the boundary row: ISO date for newest, star count for stars. */
  key: string | number;
  id: string;
};

export type BrowseQuery = {
  filters: BrowseFilters;
  sort: BrowseSort;
  cursor: BrowseCursor | null;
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
  const q = readParam(params, "q")?.slice(0, MAX_QUERY_LENGTH);
  const language = readParam(params, "language");
  const filters: BrowseFilters = {
    q: q || undefined,
    hub: slug(readParam(params, "hub")),
    type: oneOf(readParam(params, "type"), TYPES),
    access: oneOf(readParam(params, "access"), ACCESS),
    tags: cleanTags(readAll(params, "tag", MAX_TAGS * 4)),
    tool: slug(readParam(params, "tool")),
    language: language && LANGUAGE.test(language) ? language : undefined,
  };
  if (!filters.tags?.length) delete filters.tags;
  for (const key of Object.keys(filters) as (keyof BrowseFilters)[]) {
    if (filters[key] === undefined) delete filters[key];
  }
  const sort = oneOf(readParam(params, "sort"), SORTS) ?? "newest";
  const cursor = decodeCursor(readParam(params, "cursor"));
  // A cursor from another sort order points at the wrong place: start over.
  return { filters, sort, cursor: cursor?.sort === sort ? cursor : null };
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
    const sort: BrowseSort = sortCode === "s" ? "stars" : "newest";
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
  Record<Exclude<keyof BrowseFilters, "tags"> | "sort" | "cursor", string | undefined>
> & { tags?: string[] };

/**
 * Builds a browse URL from the current filters, overriding some values.
 * Undefined or empty values are left out; tags become repeated `tag` values.
 */
export function browseHref(
  basePath: string,
  query: { filters: BrowseFilters; sort: BrowseSort },
  overrides: BrowseOverrides = {},
): string {
  const params = new URLSearchParams();
  const { tags, ...rest } = { ...query.filters, ...overrides };
  const values: Record<string, string | undefined> = {
    ...rest,
    sort: query.sort === "newest" ? undefined : query.sort,
    ...(overrides.sort !== undefined ? { sort: overrides.sort } : {}),
  };
  for (const [key, value] of Object.entries(values)) {
    if (key === "sort" || key === "cursor") continue;
    if (value) params.set(key, value);
  }
  for (const tag of tags ?? []) params.append("tag", tag);
  if (values.sort) params.set("sort", values.sort);
  if (values.cursor) params.set("cursor", values.cursor);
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
