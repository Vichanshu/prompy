import "server-only";

import { db } from "@/lib/db";
import { Prisma } from "@/lib/generated/prisma/client";

import { LOGIN_METHODS, utcDayStart, windowStart } from "../overview/rules";

/**
 * Every number on the overview, counted from the admin views on each load (issue #52).
 * Samples (the seeded sample prompts and their account, which has no sign-in method) are
 * left out unless `samples` is true. Nothing here is estimated or cached.
 */
export type UserTiles = { total: number; new7: number; new30: number; verified: number; bannedNow: number; methods: Record<(typeof LOGIN_METHODS)[number], number> };
export type ContentTiles = { byStatus: Record<string, number>; reviewWaiting: number; reviewOldest: Date | null; takedowns30: number };
export type ReportTiles = { open: number; oldestOpen: Date | null; everFiled: number };
export type SearchTiles = { backlog: number; failed: number };

const n = (value: unknown): number => Number(value ?? 0);

export async function userTiles(now: Date, samples: boolean): Promise<UserTiles> {
  const real = samples ? Prisma.sql`TRUE` : Prisma.sql`EXISTS (SELECT 1 FROM "admin_user_login_methods" m WHERE m."user_id" = o."user_id")`;
  const rows = await db.$queryRaw<Record<string, unknown>[]>`
    SELECT count(*)::int AS total,
           (count(*) FILTER (WHERE o."created_at" >= ${windowStart(now, 7)}))::int AS new7,
           (count(*) FILTER (WHERE o."created_at" >= ${windowStart(now, 30)}))::int AS new30,
           (count(*) FILTER (WHERE o."email_verified"))::int AS verified,
           (count(*) FILTER (WHERE o."is_banned_now"))::int AS banned_now
      FROM "admin_user_overview" o WHERE ${real}`;
  const methods = await db.$queryRaw<{ provider_id: string; users: number }[]>`
    SELECT m."provider_id", count(DISTINCT m."user_id")::int AS users
      FROM "admin_user_login_methods" m JOIN "admin_user_overview" o ON o."user_id" = m."user_id"
     WHERE m."provider_id" IN ('credential', 'google', 'github') GROUP BY 1`;
  const r = rows[0] ?? {};
  const byMethod = { credential: 0, google: 0, github: 0 };
  for (const row of methods) if (Object.hasOwn(byMethod, row.provider_id)) byMethod[row.provider_id as keyof typeof byMethod] = n(row.users);
  return { total: n(r.total), new7: n(r.new7), new30: n(r.new30), verified: n(r.verified), bannedNow: n(r.banned_now), methods: byMethod };
}

export async function contentTiles(now: Date, samples: boolean): Promise<ContentTiles> {
  const real = samples ? Prisma.sql`TRUE` : Prisma.sql`NOT p."is_seed"`;
  const statuses = await db.$queryRaw<{ status: string; n: number }[]>`
    SELECT CASE WHEN p."status" = 'archived' AND p."archived_by_staff" THEN 'taken_down' ELSE p."status"::text END AS status, count(*)::int AS n
      FROM "admin_prompt_overview" p WHERE ${real} GROUP BY 1`;
  const takedowns = await db.$queryRaw<{ n: number }[]>`
    SELECT count(*)::int AS n FROM "admin_prompt_overview" p
     WHERE ${real} AND p."status" = 'archived' AND p."archived_by_staff" AND p."archived_at" >= ${utcDayStart(now, 29)}`;
  const queue = await db.$queryRaw<{ n: number; oldest: Date | null }[]>`
    SELECT count(*)::int AS n, min(q."submitted_at") AS oldest FROM "review_queue" q
     WHERE ${samples ? Prisma.sql`TRUE` : Prisma.sql`q."prompt_id" NOT IN (SELECT p."prompt_id" FROM "admin_prompt_overview" p WHERE p."is_seed")`}`;
  return {
    byStatus: Object.fromEntries(statuses.map((s) => [s.status, n(s.n)])),
    reviewWaiting: n(queue[0]?.n), reviewOldest: queue[0]?.oldest ?? null, takedowns30: n(takedowns[0]?.n),
  };
}

export async function reportTiles(samples: boolean): Promise<ReportTiles> {
  const real = samples ? Prisma.sql`TRUE` : Prisma.sql`r."prompt_id" NOT IN (SELECT p."prompt_id" FROM "admin_prompt_overview" p WHERE p."is_seed")`;
  const rows = await db.$queryRaw<{ open: number; oldest: Date | null; total: number }[]>`
    SELECT (count(*) FILTER (WHERE r."status" = 'open'))::int AS open,
           min(r."created_at") FILTER (WHERE r."status" = 'open') AS oldest, count(*)::int AS total
      FROM "admin_prompt_reports" r WHERE ${real}`;
  return { open: n(rows[0]?.open), oldestOpen: rows[0]?.oldest ?? null, everFiled: n(rows[0]?.total) };
}

/** Embedding jobs waiting (pending or running) and failed. Covers every prompt, samples included, since the queue is shared. */
export async function searchTiles(): Promise<SearchTiles> {
  const rows = await db.$queryRaw<{ status: string; n: number }[]>`SELECT "status"::text AS status, count(*)::int AS n FROM "search_embedding_jobs" GROUP BY 1`;
  const by = Object.fromEntries(rows.map((r) => [r.status, n(r.n)]));
  return { backlog: (by.pending ?? 0) + (by.running ?? 0), failed: by.failed ?? 0 };
}
