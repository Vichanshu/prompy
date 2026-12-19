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

/** Writes the events. An id that is already stored is skipped, so a repeat counts once. */
export async function storeEvents(
  events: StoredEvent[],
  context: { now: Date; visitorKey: string; memberKey: string | null; client: ClientInfo },
): Promise<void> {
  const { now, visitorKey, memberKey, client } = context;
  const day = new Date(`${utcDay(now)}T00:00:00.000Z`);
  await db.analyticsEvent.createMany({
    skipDuplicates: true,
    data: events.map(({ id, name, version, data, isOwn }) => {
      const rule: EventRule = EVENTS[name];
      const props = { ...data };
      const columns: Partial<Record<(typeof COLUMNS)[number] | ContextField, string | null>> = {};
      for (const column of COLUMNS) {
        const value = props[column];
        if (typeof value === "string") columns[column] = value;
        delete props[column];
      }
      for (const field of rule.context ?? []) columns[field] = client[field];
      return { id, name, version, isOwn, props, day, at: now, visitorKey, memberKey, ...columns };
    }),
  });
}

/** Records that a member used the app on this day, and nothing else about them. */
export const storeMemberDay = (userId: string, day: string) => db.$executeRaw`
  INSERT INTO "analytics_member_day" ("user_id", "day") VALUES (${userId}, ${day}::date) ON CONFLICT DO NOTHING`;
