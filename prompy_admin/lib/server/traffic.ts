import "server-only";

import { db } from "@/lib/db";
import { Prisma } from "@/lib/generated/prisma/client";

import type { Range } from "../analytics/range";
import type { Status, TotalRow } from "../analytics/totals";

/**
 * The visit, search and prompt numbers (issues #105, #106), read from the daily totals through
 * admin views. The totals hold no visitor or account key, so nothing here can show what one
 * person did. Nothing is cached.
 */

/** Totals of the range and of the period before it, for the metrics named. `page_views` says which days exist. */
export async function loadTotals(range: Range, metrics: string[]): Promise<TotalRow[]> {
  const wanted = [...new Set(["page_views", ...metrics])];
  const rows = await db.$queryRaw<(Omit<TotalRow, "total"> & { total: unknown })[]>`
    SELECT to_char("day", 'YYYY-MM-DD') AS day, "metric", "dimension", "label", "total"
      FROM "admin_analytics_daily"
     WHERE "day" BETWEEN ${range.previous.from}::date AND ${range.to}::date AND "metric" IN (${Prisma.join(wanted)})
     ORDER BY "day"`;
  return rows.map((row) => ({ ...row, total: Number(row.total) }));
}

export const loadStatuses = () => db.$queryRaw<Status[]>`
  SELECT to_char("day", 'YYYY-MM-DD') AS day, "kind" FROM "admin_analytics_status" ORDER BY "day"`;

export type Today = { page_views: number; visitors: number; sign_ins: number; searches: number; prompt_copies: number };

/** Counts for the day that is not over yet. */
export async function loadToday(): Promise<Today> {
  const [row] = await db.$queryRaw<Today[]>`SELECT "page_views", "visitors", "sign_ins", "searches", "prompt_copies" FROM "admin_analytics_today"`;
  return row;
}

export type PublicPrompt = { title: string; hub: string | null };

/** Titles of the prompts that are public now. A prompt made private or taken down is not returned, so no ranking names it. */
export async function publicPrompts(ids: string[]): Promise<Map<string, PublicPrompt>> {
  if (!ids.length) return new Map();
  const rows = await db.$queryRaw<{ id: string; title: string; hub: string | null }[]>`
    SELECT p."prompt_id"::text AS id, p."title", p."hub_name" AS hub FROM "admin_prompt_overview" p
     WHERE p."prompt_id" = ANY(${ids}::uuid[]) AND NOT p."is_seed" AND p."visibility"::text = 'public' AND p."status"::text = 'published'`;
  return new Map(rows.map((row) => [row.id, { title: row.title, hub: row.hub }]));
}

export async function hubNames(): Promise<Map<string, string>> {
  const rows = await db.$queryRaw<{ id: string; name: string }[]>`SELECT "hub_id"::text AS id, "name" FROM "admin_hub_usage"`;
  return new Map(rows.map((row) => [row.id, row.name]));
}
