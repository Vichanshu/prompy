import { LIBRARY_SCOPES, type LibraryScope } from "./types";

export const LIBRARY_PAGE_SIZE = 20;
export const LIBRARY_MAX_PAGE_SIZE = 50;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const CURSOR_MAX_LENGTH = 120;

/** Position of the last row on a page: rows are ordered by updatedAt desc, then id asc. */
export type LibraryCursor = { updatedAt: Date; id: string };

export const isPromptId = (value: unknown): value is string => typeof value === "string" && UUID.test(value);

export function parseScope(value: unknown): LibraryScope | null {
  if (value === undefined) return "private";
  return typeof value === "string" && (LIBRARY_SCOPES as readonly string[]).includes(value)
    ? (value as LibraryScope)
    : null;
}

/** Whole positive numbers only ("12"); anything else, including "1e1" or "-3", is refused. */
export function parseLimit(value: unknown): number | null {
  if (value === undefined) return LIBRARY_PAGE_SIZE;
  if (typeof value !== "string" || !/^[1-9][0-9]{0,3}$/.test(value)) return null;
  return Math.min(Number(value), LIBRARY_MAX_PAGE_SIZE);
}

export function encodeCursor(cursor: LibraryCursor): string {
  return Buffer.from(JSON.stringify([cursor.updatedAt.toISOString(), cursor.id])).toString("base64url");
}

/**
 * Reads a cursor from a URL. It is not a secret and needs no signature: the
 * list query always filters by the signed-in owner, so a made-up cursor can
 * only choose a different starting point among the caller's own prompts.
 * Returns undefined when absent and null when present but invalid.
 */
export function decodeCursor(value: unknown): LibraryCursor | null | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || value.length > CURSOR_MAX_LENGTH || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    if (!Array.isArray(parsed) || parsed.length !== 2) return null;
    const [at, id] = parsed as unknown[];
    if (typeof at !== "string" || !ISO.test(at) || !isPromptId(id)) return null;
    const updatedAt = new Date(at);
    // Dates like Feb 30 roll over to another day; accept only exact round-trips.
    return updatedAt.toISOString() === at ? { updatedAt, id: id.toLowerCase() } : null;
  } catch {
    return null;
  }
}

export type LibraryParams = { scope: LibraryScope; limit: number; cursor: LibraryCursor | null };

/** Validates URL parameters. Returns an error message instead of guessing a default. */
export function parseLibraryParams(
  raw: Record<string, string | string[] | undefined>,
): { ok: true; params: LibraryParams } | { ok: false; error: string } {
  const scope = parseScope(raw.scope);
  if (!scope) return { ok: false, error: "Unknown library section." };
  const limit = parseLimit(raw.limit);
  if (limit === null) return { ok: false, error: "limit must be a whole number." };
  const cursor = decodeCursor(raw.cursor);
  if (cursor === null) return { ok: false, error: "That page link is not valid." };
  return { ok: true, params: { scope, limit, cursor: cursor ?? null } };
}
