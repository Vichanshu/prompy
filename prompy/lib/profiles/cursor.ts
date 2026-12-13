/**
 * Keyset cursors for profile collection pages. Every tab sorts by a timestamp
 * (newest first) with a UUID tie-breaker, so one cursor shape fits all tabs.
 * The cursor names its tab: a cursor from another tab starts over.
 */
import { COLLECTION_TABS, type CollectionTab } from "./tabs";

export type CollectionCursor = {
  tab: CollectionTab;
  direction: "after" | "before";
  at: Date;
  id: string;
};

/** 1970-01-01 (the fallback key) to the end of year 9999. */
const EARLIEST = 0;
const LATEST = Date.UTC(9999, 11, 31, 23, 59, 59, 999);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const toBase64Url = (text: string) =>
  Buffer.from(text, "utf8").toString("base64url");

export function encodeCollectionCursor(cursor: CollectionCursor): string {
  return toBase64Url(
    JSON.stringify([
      COLLECTION_TABS.indexOf(cursor.tab),
      cursor.direction === "before" ? "b" : "a",
      cursor.at.toISOString(),
      cursor.id,
    ]),
  );
}

/** Returns null for anything that is not a cursor this module produced for this tab. */
export function decodeCollectionCursor(value: unknown, tab: CollectionTab): CollectionCursor | null {
  if (typeof value !== "string" || value.length > 200 || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    if (!Array.isArray(parsed) || parsed.length !== 4) return null;
    const [tabIndex, direction, at, id] = parsed;
    if (tabIndex !== COLLECTION_TABS.indexOf(tab)) return null;
    if (direction !== "a" && direction !== "b") return null;
    if (typeof at !== "string" || at.length > 40 || typeof id !== "string" || !UUID.test(id)) return null;
    const date = new Date(at);
    // Only dates PostgreSQL and this app can hold; anything else starts over.
    const time = date.getTime();
    if (Number.isNaN(time) || time < EARLIEST || time > LATEST) return null;
    return { tab, direction: direction === "b" ? "before" : "after", at: date, id: id.toLowerCase() };
  } catch {
    return null;
  }
}

/**
 * Given rows fetched with one extra (limit + 1) in query order, returns the
 * page in display order plus cursors for the neighbouring pages.
 */
export function pageFromRows<T>(
  rows: T[],
  limit: number,
  cursor: CollectionCursor | null,
  tab: CollectionTab,
  keyOf: (row: T) => { at: Date; id: string },
): { items: T[]; next: string | null; prev: string | null } {
  const backwards = cursor?.direction === "before";
  const more = rows.length > limit;
  const page = rows.slice(0, limit);
  if (backwards) page.reverse();
  const first = page[0];
  const last = page[page.length - 1];
  const hasNext = backwards ? true : more;
  const hasPrev = backwards ? more : cursor !== null;
  const make = (row: T | undefined, direction: CollectionCursor["direction"]) =>
    row ? encodeCollectionCursor({ tab, direction, ...keyOf(row) }) : null;
  return {
    items: page,
    next: hasNext ? make(last, "after") : null,
    prev: hasPrev ? make(first, "before") : null,
  };
}
