/**
 * Prompt directory filters and paging, parsed from the page address. Everything
 * is validated here; a hand-edited address cannot reach the database in any
 * other shape. Search text is capped and its wildcards are escaped.
 */
import { z } from "zod";

export const PROMPT_PAGE_SIZE = 50;
export const SEARCH_MIN = 2;
export const SEARCH_MAX = 80;

/** What staff see as a status. "taken_down" is an archive done by staff; "archived" is the owner's. */
export const STATUS_FILTERS = ["draft", "submitted", "changes_requested", "published", "rejected", "archived", "taken_down"] as const;
export type StatusFilter = (typeof STATUS_FILTERS)[number];

export const STATUS_LABEL: Record<StatusFilter, string> = {
  draft: "Draft", submitted: "Waiting for review", changes_requested: "Changes requested", published: "Published",
  rejected: "Rejected", archived: "Archived by owner", taken_down: "Taken down by staff",
};

export type PromptFilters = {
  q: string | null;
  status: StatusFilter | null;
  visibility: "public" | "private" | null;
  access: "free" | "paid" | null;
  hub: string | null;
  seed: "yes" | "no" | null;
  ownerBanned: boolean;
  after: PromptCursor | null;
};
export type PromptCursor = { at: string; id: string };

const cursorSchema = z.strictObject({ at: z.string().datetime({ offset: true }), id: z.uuid() });
const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value)?.trim();

export const encodePromptCursor = (cursor: PromptCursor): string => Buffer.from(JSON.stringify(cursor)).toString("base64url");
export function decodePromptCursor(value: unknown): PromptCursor | null {
  if (typeof value !== "string" || !value || value.length > 200) return null;
  try {
    const parsed = cursorSchema.safeParse(JSON.parse(Buffer.from(value, "base64url").toString("utf8")));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function parsePromptFilters(params: Record<string, string | string[] | undefined>): PromptFilters {
  const q = one(params.q);
  const status = one(params.status);
  const visibility = one(params.visibility);
  const access = one(params.access);
  const hub = one(params.hub);
  const seed = one(params.seed);
  return {
    q: q && q.length >= SEARCH_MIN && q.length <= SEARCH_MAX && !/[\u0000-\u001f]/.test(q) ? q : null,
    status: (STATUS_FILTERS as readonly string[]).includes(status ?? "") ? (status as StatusFilter) : null,
    visibility: visibility === "public" || visibility === "private" ? visibility : null,
    access: access === "free" || access === "paid" ? access : null,
    hub: hub && hub.length <= 80 && !/[\u0000-\u001f]/.test(hub) ? hub : null,
    seed: seed === "yes" || seed === "no" ? seed : null,
    ownerBanned: one(params.ownerBanned) === "yes",
    after: decodePromptCursor(one(params.after)),
  };
}

/** The text to match with ILIKE ... ESCAPE '\': wildcards in what staff typed are literal. */
export const likePattern = (text: string): string => `%${text.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;

export function promptQuery(filters: Omit<PromptFilters, "after">, after?: PromptCursor | null): string {
  const query = new URLSearchParams();
  if (filters.q) query.set("q", filters.q);
  if (filters.status) query.set("status", filters.status);
  if (filters.visibility) query.set("visibility", filters.visibility);
  if (filters.access) query.set("access", filters.access);
  if (filters.hub) query.set("hub", filters.hub);
  if (filters.seed) query.set("seed", filters.seed);
  if (filters.ownerBanned) query.set("ownerBanned", "yes");
  if (after) query.set("after", encodePromptCursor(after));
  const text = query.toString();
  return text ? `?${text}` : "";
}

/** The status staff see, from the stored status and the takedown flag. */
export const displayStatus = (status: string, staffTakedown: boolean): StatusFilter =>
  status === "archived" && staffTakedown ? "taken_down" : ((STATUS_FILTERS as readonly string[]).includes(status) ? (status as StatusFilter) : "draft");
