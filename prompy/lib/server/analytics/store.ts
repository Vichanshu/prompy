import "server-only";
import { createHmac, randomBytes } from "node:crypto";
import { EVENTS, type CleanEvent, type ContextField, type EventRule } from "@/lib/analytics/catalog";
import type { ClientInfo } from "@/lib/analytics/client-info";
import { db } from "@/lib/db";
import { Prisma } from "@/lib/generated/prisma/client";
import { publicListingConditions } from "../listing-sql";

/** Database side of analytics. Callers decide whether an event may be stored; this only reads and writes. */

export const utcDay = (now: Date) => now.toISOString().slice(0, 10);

let current: { day: string; salt: string } | null = null;

/**
 * The day's random salt. Kept in memory for the day, so a busy server asks the
 * database once. The first use on a day also records that collection is running,
 * if the last thing recorded was that it stopped (or nothing was).
 */
async function saltFor(day: string): Promise<string> {
  if (current?.day === day) return current.salt;
  await db.$executeRaw`
    INSERT INTO "analytics_salt" ("day", "salt") VALUES (${day}::date, ${randomBytes(32).toString("hex")})
    ON CONFLICT ("day") DO NOTHING`;
  const rows = await db.$queryRaw<{ salt: string }[]>`SELECT "salt" FROM "analytics_salt" WHERE "day" = ${day}::date`;
  await db.$executeRaw`
    INSERT INTO "analytics_status" ("day", "kind")
    SELECT ${day}::date, 'started'
     WHERE coalesce((SELECT "kind" FROM "analytics_status" WHERE "kind" IN ('started', 'stopped')
                      ORDER BY "at" DESC LIMIT 1), 'stopped') = 'stopped'
    ON CONFLICT ("day", "kind") DO UPDATE SET "at" = CURRENT_TIMESTAMP`;
  current = { day, salt: rows[0].salt };
  return current.salt;
}

/** Keys for one request. They cannot be worked out again once the day's salt is deleted. */
export async function makeKeys(day: string, address: string, agent: string, userId: string | null) {
  const salt = await saltFor(day);
  const key = (kind: string, value: string) =>
    createHmac("sha256", salt).update(`${kind}\n${value}`).digest("hex").slice(0, 32);
  return { visitorKey: key("visitor", `${address}\n${agent}`), memberKey: userId ? key("member", userId) : null };
}

/** Marks a day whose totals are missing events. */
export const markIncomplete = (day: string) => db.$executeRaw`
  INSERT INTO "analytics_status" ("day", "kind") VALUES (${day}::date, 'incomplete') ON CONFLICT DO NOTHING`;

/** Owners of the prompts anyone may see now, by prompt id. Private, unpublished and sample prompts are missing. */
export async function listedPrompts(ids: string[]): Promise<Map<string, string | null>> {
  if (!ids.length) return new Map();
  const rows = await db.$queryRaw<{ id: string; owner_id: string | null }[]>`
    SELECT p."id"::text AS "id", p."owner_id" FROM "prompt" p
     WHERE p."id" = ANY(${ids}::uuid[]) AND ${Prisma.join(publicListingConditions(false), " AND ")}`;
  return new Map(rows.map((row) => [row.id, row.owner_id]));
}

export async function activeHubs(ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const rows = await db.hub.findMany({ where: { id: { in: ids }, isActive: true }, select: { id: true } });
  return new Set(rows.map((row) => row.id));
}

const COLUMNS = [
  "route", "promptId", "hubId", "searchId", "referrerHost", "utmSource", "utmMedium", "utmCampaign",
] as const;

export type StoredEvent = CleanEvent & { isOwn: boolean };

/** Writes the events and returns those stored. An id that is already stored is skipped, so a repeat counts once. */
export async function storeEvents(
  events: StoredEvent[],
  context: { now: Date; visitorKey: string; memberKey: string | null; client: ClientInfo },
): Promise<StoredEvent[]> {
  const { now, visitorKey, memberKey, client } = context;
  const day = new Date(`${utcDay(now)}T00:00:00.000Z`);
  // A millisecond apart, so events sent together keep their order. Just before midnight
  // the whole batch starts earlier, so it stays inside its day.
  const first = Math.min(now.getTime(), day.getTime() + 86_400_000 - events.length);
  const made = await db.analyticsEvent.createManyAndReturn({
    skipDuplicates: true,
    select: { id: true },
    data: events.map(({ id, name, version, data, isOwn }, index) => {
      const at = new Date(first + index);
      const rule: EventRule = EVENTS[name];
      const props = { ...data };
      const columns: Partial<Record<(typeof COLUMNS)[number] | ContextField, string | null>> = {};
      for (const column of COLUMNS) {
        const value = props[column];
        if (typeof value === "string") columns[column] = value;
        delete props[column];
      }
      for (const field of rule.context ?? []) columns[field] = client[field];
      return { id, name, version, isOwn, props, day, at, visitorKey, memberKey, ...columns };
    }),
  });
  const stored = new Set(made.map((row) => row.id));
  return events.filter((event) => stored.has(event.id.toLowerCase()));
}

/** Records that a member used the app on this day, and nothing else about them. */
export const storeMemberDay = (userId: string, day: string) => db.$executeRaw`
  INSERT INTO "analytics_member_day" ("user_id", "day") VALUES (${userId}, ${day}::date) ON CONFLICT DO NOTHING`;

/**
 * Keeps where a new account came from: the page and source of the first page
 * view this browser sent today. Empty when there is none, which reads as unknown.
 */
export const storeSignupSource = (userId: string, day: string, visitorKey: string) => db.$executeRaw`
  INSERT INTO "analytics_signup_source" ("user_id", "route", "referrer_host", "utm_source", "utm_medium", "utm_campaign")
  SELECT ${userId}, f."route", f."referrer_host", f."utm_source", f."utm_medium", f."utm_campaign"
    FROM (SELECT 1) one
    LEFT JOIN LATERAL (
      SELECT coalesce(e."props"->>'intended', e."route") AS "route", e."referrer_host", e."utm_source", e."utm_medium", e."utm_campaign"
        FROM "analytics_event" e
       WHERE e."day" = ${day}::date AND e."name" = 'page_view' AND e."visitor_key" = ${visitorKey}
       ORDER BY e."at", e."id" LIMIT 1) f ON true
  ON CONFLICT ("user_id") DO NOTHING`;

/** Marks that a new member copied someone else's prompt in their first week. Says nothing about which or when. */
export const storeFirstWeekCopy = (userId: string) => db.$executeRaw`
  UPDATE "analytics_signup_source" SET "copied_in_first_week" = true
   WHERE "user_id" = ${userId} AND NOT "copied_in_first_week" AND "created_at" > CURRENT_TIMESTAMP - interval '7 days'`;
