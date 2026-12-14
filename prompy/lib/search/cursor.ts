/**
 * Page tokens for search results. Relevance order cannot be keyset-paged, so
 * a token holds an offset into the capped result list plus a fingerprint of
 * the query, filters, sort and mode it belongs to. A token that does not
 * decode, is out of range or belongs to another search is ignored: the
 * visitor sees page 1, never an error or a page of some other search.
 */
import { MAX_SEARCH_RESULTS } from "./config";

export type SearchMode = "hybrid" | "keyword";

export type SearchCursor = {
  offset: number;
  fingerprint: string;
  mode: SearchMode;
};

const PREFIX = "s1.";

/** 32-bit FNV-1a, hex. Not a security boundary: it only spots mismatches. */
function fnv1a(text: string): string {
  let hash = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(text)) {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

/** Identifies one search: the same inputs always give the same value. */
export function searchFingerprint(input: {
  q: string;
  sort: string;
  filters: Record<string, unknown>;
}): string {
  const filters = Object.keys(input.filters)
    .filter((key) => key !== "q" && input.filters[key] !== undefined)
    .sort()
    .map((key) => [key, input.filters[key]]);
  return fnv1a(JSON.stringify([input.q.toLocaleLowerCase("en"), input.sort, filters]));
}

export function encodeSearchCursor(cursor: SearchCursor): string {
  return `${PREFIX}${cursor.mode === "hybrid" ? "h" : "k"}.${cursor.offset}.${cursor.fingerprint}`;
}

/**
 * Returns null for anything that is not a valid token this module made. The
 * search itself also checks the offset against its page size and results.
 */
export function decodeSearchCursor(value: string | undefined): SearchCursor | null {
  if (!value || value.length > 40 || !value.startsWith(PREFIX)) return null;
  const match = /^s1\.([hk])\.(\d{1,4})\.([0-9a-f]{8})$/.exec(value);
  if (!match) return null;
  const offset = Number(match[2]);
  if (!Number.isSafeInteger(offset) || offset <= 0) return null;
  if (offset >= MAX_SEARCH_RESULTS) return null;
  return { mode: match[1] === "h" ? "hybrid" : "keyword", offset, fingerprint: match[3]! };
}
