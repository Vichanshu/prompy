/**
 * Audit viewer filters and paging, parsed from the page address. Everything is
 * validated here; a hand-edited address cannot reach the database in any shape
 * but the one the functions expect.
 */
import { z } from "zod";

export const AUDIT_PAGE_SIZE = 50;
export const EXPORT_MAX_ROWS = 5000;

export type AuditFilters = {
  actor: string | null;
  action: string | null;
  targetType: string | null;
  targetId: string | null;
  /** Inclusive start day, UTC. */
  from: Date | null;
  /** Exclusive end instant: the day after the chosen last day, UTC. */
  to: Date | null;
  fromText: string;
  toText: string;
};

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value)?.trim();
const match = (value: string | undefined, pattern: RegExp, max: number) =>
  value && value.length <= max && pattern.test(value) ? value : null;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
function day(value: string | undefined): Date | null {
  if (!value || !DAY.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : date;
}

export function parseAuditFilters(params: Record<string, string | string[] | undefined>): AuditFilters {
  const from = day(one(params.from));
  const lastDay = day(one(params.to));
  return {
    actor: match(one(params.actor), /^[\w.@-]+$/, 64),
    action: match(one(params.action), /^[a-z_]+\.[a-z_]+$/, 60),
    targetType: match(one(params.targetType), /^[a-z_]+$/, 40),
    // An id is shown as text and compared exactly; printable characters only.
    targetId: match(one(params.targetId), /^[\x21-\x7e]+$/, 80),
    from,
    to: lastDay ? new Date(lastDay.getTime() + 86_400_000) : null,
    fromText: from ? from.toISOString().slice(0, 10) : "",
    toText: lastDay ? lastDay.toISOString().slice(0, 10) : "",
  };
}

const auditCursor = z.strictObject({ at: z.string().datetime({ offset: true }), id: z.string().regex(/^\d{1,18}$/) });
const eventCursor = z.strictObject({ at: z.string().datetime({ offset: true }), id: z.uuid() });
export type AuditCursor = z.infer<typeof auditCursor>;

const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
function decode<T>(schema: z.ZodType<T>, value: unknown): T | null {
  if (typeof value !== "string" || !value || value.length > 200) return null;
  try {
    const parsed = schema.safeParse(JSON.parse(Buffer.from(value, "base64url").toString("utf8")));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export const encodeAuditCursor = (cursor: AuditCursor) => encode(cursor);
export const decodeAuditCursor = (value: unknown) => decode(auditCursor, value);
export const encodeEventCursor = (cursor: { at: string; id: string }) => encode(cursor);
export const decodeEventCursor = (value: unknown) => decode(eventCursor, value);

/** The query string for a filter set, leaving out empty values; `extra` adds tab and cursor. */
export function auditQuery(filters: Partial<Record<"actor" | "action" | "targetType" | "targetId", string | null>> & { fromText?: string; toText?: string }, extra: Record<string, string | undefined> = {}): string {
  const query = new URLSearchParams();
  for (const key of ["actor", "action", "targetType", "targetId"] as const) if (filters[key]) query.set(key, filters[key]!);
  if (filters.fromText) query.set("from", filters.fromText);
  if (filters.toText) query.set("to", filters.toText);
  for (const [key, value] of Object.entries(extra)) if (value) query.set(key, value);
  const text = query.toString();
  return text ? `?${text}` : "";
}

/** A link to the trail of one thing (a user, prompt, report or order), for the pages that come later. */
export const auditHref = (targetType: string, targetId: string): string => `/audit${auditQuery({ targetType, targetId })}`;
