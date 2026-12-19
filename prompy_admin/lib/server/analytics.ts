import "server-only";

import { db } from "@/lib/db";
import { Prisma } from "@/lib/generated/prisma/client";

import type { Period } from "../analytics/range";
import { LOGIN_METHODS } from "../overview/rules";

/**
 * Analytics counted from existing records through the admin views (issue #98). Days are UTC.
 * Left out everywhere: staff accounts, and the sample prompts with their account (it has no
 * sign-in method). Nothing here is estimated or cached.
 */
export type SignupDay = { day: string; signups: number; verified: number };
export type Signups = { days: SignupDay[]; previous: number; methods: Record<(typeof LOGIN_METHODS)[number], number> };
export type PublishedDay = { day: string; published: number };
export type Publishing = { days: PublishedDay[]; previous: number; free: number; paid: number; newCreators: number; previousCreators: number };
export type Reviews = { approve: number; request_changes: number; reject: number; previous: number; timed: number; medianSeconds: number | null; slowestSeconds: number | null };
export type StarDay = { day: string; stars: number };
export type TopPrompt = { id: string; title: string; stars: number };
export type TopHub = { name: string; stars: number };
export type Stars = { days: StarDay[]; previous: number; prompts: TopPrompt[]; hubs: TopHub[] };

const TOP = 10;
const n = (value: unknown): number => Number(value ?? 0);
const utcDay = (column: Prisma.Sql) => Prisma.sql`to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`;
const within = (column: Prisma.Sql, p: Period) => Prisma.sql`${column} >= ${p.start} AND ${column} < ${p.end}`;

/** Members of `admin_user_overview o`: not staff, and not the sample account. */
const MEMBER = Prisma.sql`NOT (string_to_array(replace(o."role", ' ', ''), ',') && ARRAY['reviewer', 'admin', 'superadmin'])
  AND EXISTS (SELECT 1 FROM "admin_user_login_methods" m WHERE m."user_id" = o."user_id")`;
/** Prompts of `admin_prompt_overview p` that are not samples and not owned by staff. */
const MEMBER_PROMPT = Prisma.sql`NOT p."is_seed" AND EXISTS (SELECT 1 FROM "admin_user_overview" o WHERE o."user_id" = p."owner_id" AND ${MEMBER})`;

export async function signupStats(range: Period, previous: Period): Promise<Signups> {
  const created = Prisma.sql`o."created_at"`;
  const [days, before, methods] = await Promise.all([
    db.$queryRaw<SignupDay[]>`
      SELECT ${utcDay(created)} AS day, count(*)::int AS signups, (count(*) FILTER (WHERE o."email_verified"))::int AS verified
        FROM "admin_user_overview" o WHERE ${MEMBER} AND ${within(created, range)} GROUP BY 1 ORDER BY 1`,
    db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM "admin_user_overview" o WHERE ${MEMBER} AND ${within(created, previous)}`,
    db.$queryRaw<{ provider_id: string; n: number }[]>`
      SELECT l."provider_id", count(DISTINCT l."user_id")::int AS n
        FROM "admin_user_login_methods" l JOIN "admin_user_overview" o ON o."user_id" = l."user_id"
       WHERE ${MEMBER} AND ${within(created, range)} GROUP BY 1`,
  ]);
  const byMethod = { credential: 0, google: 0, github: 0 };
  for (const row of methods) if (Object.hasOwn(byMethod, row.provider_id)) byMethod[row.provider_id as keyof typeof byMethod] = n(row.n);
  return { days, previous: n(before[0]?.n), methods: byMethod };
}

export async function publishingStats(range: Period, previous: Period): Promise<Publishing> {
  const published = Prisma.sql`p."published_at"`;
  const firstPublished = Prisma.sql`f."first"`;
  const [days, totals, creators] = await Promise.all([
    db.$queryRaw<PublishedDay[]>`
      SELECT ${utcDay(published)} AS day, count(*)::int AS published
        FROM "admin_prompt_overview" p WHERE ${MEMBER_PROMPT} AND ${within(published, range)} GROUP BY 1 ORDER BY 1`,
    db.$queryRaw<{ free: number; paid: number; previous: number }[]>`
      SELECT (count(*) FILTER (WHERE ${within(published, range)} AND p."access"::text = 'free'))::int AS free,
             (count(*) FILTER (WHERE ${within(published, range)} AND p."access"::text = 'paid'))::int AS paid,
             (count(*) FILTER (WHERE ${within(published, previous)}))::int AS previous
        FROM "admin_prompt_overview" p WHERE ${MEMBER_PROMPT}`,
    db.$queryRaw<{ now: number; previous: number }[]>`
      SELECT (count(*) FILTER (WHERE ${within(firstPublished, range)}))::int AS now,
             (count(*) FILTER (WHERE ${within(firstPublished, previous)}))::int AS previous
        FROM (SELECT min(p."published_at") AS first FROM "admin_prompt_overview" p WHERE ${MEMBER_PROMPT} GROUP BY p."owner_id") f`,
  ]);
  return {
    days, previous: n(totals[0]?.previous), free: n(totals[0]?.free), paid: n(totals[0]?.paid),
    newCreators: n(creators[0]?.now), previousCreators: n(creators[0]?.previous),
  };
}

export async function reviewStats(range: Period, previous: Period): Promise<Reviews> {
  const decided = Prisma.sql`d."created_at"`;
  const inRange = within(decided, range);
  const seconds = Prisma.sql`extract(epoch FROM d."created_at" - r."submitted_at")`;
  const timed = Prisma.sql`${inRange} AND r."submitted_at" <= d."created_at"`;
  const rows = await db.$queryRaw<Record<string, unknown>[]>`
    SELECT (count(*) FILTER (WHERE ${inRange} AND d."decision" = 'approve'))::int AS approve,
           (count(*) FILTER (WHERE ${inRange} AND d."decision" = 'request_changes'))::int AS request_changes,
           (count(*) FILTER (WHERE ${inRange} AND d."decision" = 'reject'))::int AS reject,
           (count(*) FILTER (WHERE ${within(decided, previous)}))::int AS previous,
           (count(*) FILTER (WHERE ${timed}))::int AS timed,
           (percentile_cont(0.5) WITHIN GROUP (ORDER BY ${seconds}) FILTER (WHERE ${timed}))::float8 AS median,
           (max(${seconds}) FILTER (WHERE ${timed}))::float8 AS slowest
      FROM "admin_prompt_decisions" d
      JOIN "admin_prompt_revisions" r ON r."revision_id" = d."revision_id"
      JOIN "admin_prompt_overview" p ON p."prompt_id" = d."prompt_id"
     WHERE ${MEMBER_PROMPT}`;
  const r = rows[0] ?? {};
  return {
    approve: n(r.approve), request_changes: n(r.request_changes), reject: n(r.reject), previous: n(r.previous), timed: n(r.timed),
    medianSeconds: r.median == null ? null : n(r.median), slowestSeconds: r.slowest == null ? null : n(r.slowest),
  };
}

/** Stars on any prompt that is not a sample. The lists name only prompts that are public now, so no private title is shown. */
export async function starStats(range: Period, previous: Period): Promise<Stars> {
  const between = (p: Period) => Prisma.sql`s."day" BETWEEN ${p.from}::date AND ${p.to}::date`;
  const from = Prisma.sql`FROM "admin_star_daily" s JOIN "admin_prompt_overview" p ON p."prompt_id" = s."prompt_id" WHERE NOT p."is_seed"`;
  const listed = Prisma.sql`p."visibility"::text = 'public' AND p."status"::text = 'published'`;
  const [days, before, prompts, hubs] = await Promise.all([
    db.$queryRaw<StarDay[]>`SELECT to_char(s."day", 'YYYY-MM-DD') AS day, sum(s."stars")::int AS stars ${from} AND ${between(range)} GROUP BY 1 ORDER BY 1`,
    db.$queryRaw<{ n: number }[]>`SELECT coalesce(sum(s."stars"), 0)::int AS n ${from} AND ${between(previous)}`,
    db.$queryRaw<TopPrompt[]>`
      SELECT p."prompt_id"::text AS id, p."title", sum(s."stars")::int AS stars ${from} AND ${listed} AND ${between(range)}
       GROUP BY p."prompt_id", p."title" ORDER BY 3 DESC, 1 LIMIT ${TOP}`,
    db.$queryRaw<TopHub[]>`
      SELECT p."hub_name" AS name, sum(s."stars")::int AS stars ${from} AND ${listed} AND p."hub_name" IS NOT NULL AND ${between(range)}
       GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT ${TOP}`,
  ]);
  return { days, previous: n(before[0]?.n), prompts, hubs };
}

export type Loaded<T> = { ok: true; data: T } | { ok: false };
/** Runs one section's queries. A failure hides only that section, and the log line carries no query or data. */
export async function load<T>(section: string, run: () => Promise<T>): Promise<Loaded<T>> {
  try {
    return { ok: true, data: await run() };
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    console.error(`[prompy-admin] analytics section ${section} failed:`, error instanceof Error ? error.name : "unknown error", typeof code === "string" ? code : "");
    return { ok: false };
  }
}
