/**
 * Queue filters and paging, parsed from the address of the page. Everything
 * is validated here, so a hand-edited address cannot reach the database.
 */
import { z } from "zod";

export const QUEUE_PAGE_SIZE = 25;

export type QueueFilters = {
  kind: "new" | "update" | "all";
  access: "free" | "paid" | "all";
  /** A hub name, or null for every hub. */
  hub: string | null;
  after: Cursor | null;
};

export type Cursor = { at: string; id: string };

const cursorSchema = z.strictObject({
  at: z.string().datetime({ offset: true }),
  id: z.uuid(),
});

export function encodeCursor(cursor: Cursor): string {
  return Buffer.from(JSON.stringify(cursor)).toString("base64url");
}

export function decodeCursor(value: unknown): Cursor | null {
  if (typeof value !== "string" || value.length === 0 || value.length > 200) return null;
  try {
    const parsed = cursorSchema.safeParse(JSON.parse(Buffer.from(value, "base64url").toString("utf8")));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

export function parseQueueFilters(params: Record<string, string | string[] | undefined>): QueueFilters {
  const kind = one(params.kind);
  const access = one(params.access);
  const hub = one(params.hub)?.trim();
  return {
    kind: kind === "new" || kind === "update" ? kind : "all",
    access: access === "free" || access === "paid" ? access : "all",
    hub: hub && hub.length <= 80 ? hub : null,
    after: decodeCursor(one(params.after)),
  };
}

/** The query string for a filter set, leaving out defaults. */
export function queueQuery(filters: Omit<QueueFilters, "after">, after?: Cursor | null): string {
  const query = new URLSearchParams();
  if (filters.kind !== "all") query.set("kind", filters.kind);
  if (filters.access !== "all") query.set("access", filters.access);
  if (filters.hub) query.set("hub", filters.hub);
  if (after) query.set("after", encodeCursor(after));
  const text = query.toString();
  return text ? `?${text}` : "";
}

/** "3 hours", "2 days": how long a submission has waited. */
export function waitingLabel(submittedAt: Date | null, now: Date = new Date()): string {
  if (!submittedAt) return "-";
  const minutes = Math.max(0, Math.floor((now.getTime() - submittedAt.getTime()) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} hour${hours === 1 ? "" : "s"}`;
  const days = Math.floor(hours / 24);
  return `${days} days`;
}

/** Waiting longer than two days is flagged so the queue stays fair. */
export const isOverdue = (submittedAt: Date | null, now: Date = new Date()): boolean =>
  !!submittedAt && now.getTime() - submittedAt.getTime() > 48 * 3_600_000;
