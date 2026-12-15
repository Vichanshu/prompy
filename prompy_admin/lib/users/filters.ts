/**
 * User directory filters and paging, parsed from the page address. Everything
 * is validated here; a hand-edited address cannot reach the database in any
 * other shape. The search text is capped and its wildcards are escaped.
 */
import { z } from "zod";

export const USER_PAGE_SIZE = 50;
export const SEARCH_MIN = 2;
export const SEARCH_MAX = 80;

export const ROLES = ["user", "reviewer", "admin", "superadmin"] as const;
export const METHODS = ["credential", "google", "github"] as const;
export const BAN_STATES = ["now", "expired", "never"] as const;

export type UserFilters = {
  q: string | null;
  role: (typeof ROLES)[number] | null;
  ban: (typeof BAN_STATES)[number] | null;
  verified: "yes" | "no" | null;
  method: (typeof METHODS)[number] | null;
  published: boolean;
  /** Inclusive start day, UTC. */
  from: Date | null;
  /** Exclusive end: the day after the chosen last day, UTC. */
  to: Date | null;
  fromText: string;
  toText: string;
  after: UserCursor | null;
};

export type UserCursor = { at: string; id: string };

const cursorSchema = z.strictObject({ at: z.string().datetime({ offset: true }), id: z.string().min(1).max(64) });
const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value)?.trim();
const pick = <T extends readonly string[]>(list: T, value: string | undefined): T[number] | null => (value && (list as readonly string[]).includes(value) ? (value as T[number]) : null);

export const encodeUserCursor = (cursor: UserCursor): string => Buffer.from(JSON.stringify(cursor)).toString("base64url");
export function decodeUserCursor(value: unknown): UserCursor | null {
  if (typeof value !== "string" || !value || value.length > 200) return null;
  try {
    const parsed = cursorSchema.safeParse(JSON.parse(Buffer.from(value, "base64url").toString("utf8")));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
function day(value: string | undefined): Date | null {
  if (!value || !DAY.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : date;
}

export function parseUserFilters(params: Record<string, string | string[] | undefined>): UserFilters {
  const q = one(params.q);
  const from = day(one(params.from));
  const lastDay = day(one(params.to));
  const verified = one(params.verified);
  return {
    q: q && q.length >= SEARCH_MIN && q.length <= SEARCH_MAX && !/[\u0000-\u001f]/.test(q) ? q : null,
    role: pick(ROLES, one(params.role)),
    ban: pick(BAN_STATES, one(params.ban)),
    verified: verified === "yes" || verified === "no" ? verified : null,
    method: pick(METHODS, one(params.method)),
    published: one(params.published) === "yes",
    from,
    to: lastDay ? new Date(lastDay.getTime() + 86_400_000) : null,
    fromText: from ? from.toISOString().slice(0, 10) : "",
    toText: lastDay ? lastDay.toISOString().slice(0, 10) : "",
    after: decodeUserCursor(one(params.after)),
  };
}

/** The text to match with ILIKE ... ESCAPE '\': wildcards in what the admin typed are literal. */
export const likePattern = (text: string): string => `%${text.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;

export function userQuery(filters: Omit<UserFilters, "after" | "from" | "to">, after?: UserCursor | null): string {
  const query = new URLSearchParams();
  if (filters.q) query.set("q", filters.q);
  if (filters.role) query.set("role", filters.role);
  if (filters.ban) query.set("ban", filters.ban);
  if (filters.verified) query.set("verified", filters.verified);
  if (filters.method) query.set("method", filters.method);
  if (filters.published) query.set("published", "yes");
  if (filters.fromText) query.set("from", filters.fromText);
  if (filters.toText) query.set("to", filters.toText);
  if (after) query.set("after", encodeUserCursor(after));
  const text = query.toString();
  return text ? `?${text}` : "";
}

/** A user's ban in words, from the overview view's flags. */
export function banLabel(banned: boolean, bannedNow: boolean, expires: Date | null): string {
  if (!banned) return "Not banned";
  if (bannedNow) return expires ? `Banned until ${expires.toISOString().slice(0, 16).replace("T", " ")} UTC` : "Banned (no end date)";
  return "Ban expired";
}

/** Initials for the avatar placeholder (no image is loaded from an outside host). */
export function initials(name: string | null | undefined): string {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean);
  return ((words[0]?.[0] ?? "?") + (words.length > 1 ? words[words.length - 1][0] : "")).toUpperCase();
}
