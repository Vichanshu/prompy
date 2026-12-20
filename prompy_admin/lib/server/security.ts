import "server-only";

import { db } from "@/lib/db";

import { daysBetween, FAILURES_MIN, IP_CLUSTER_LOOKBACK_DAYS, IP_CLUSTER_MIN, IP_CLUSTER_WINDOW_HOURS, MANY_SESSIONS_MIN, SIGN_IN_DAYS, SIGNUP_DAYS, BURST_BASELINE_DAYS, signupDays, type DayCount } from "../security/rules";

/**
 * Reads for the Security page (admins only), all from the admin views and one admin-checked
 * function. Nothing here changes data. IP addresses appear only because this page is for
 * admins; they are never put into a URL. Every number is counted from the rows on each load.
 */
type Row = Record<string, unknown>;
const n = (value: unknown): number => Number(value ?? 0);
const str = (value: unknown): string | null => (value == null ? null : String(value));
const dayOf = (value: unknown): string => (value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10));

/** Staff sign-in events counted per UTC day and type, for the last 7 days (today included). */
export async function signInCounts(now: Date): Promise<{ days: string[]; byType: Record<string, number>; perDay: Record<string, Record<string, number>> }> {
  const first = new Date(now.getTime());
  first.setUTCDate(first.getUTCDate() - (SIGN_IN_DAYS - 1));
  const days = daysBetween(first, now);
  const rows = await db.$queryRaw<Row[]>`
    SELECT "day", "event_type", "events" FROM "admin_signin_daily" WHERE "day" >= ${days[0]}::date`;
  const byType: Record<string, number> = {};
  const perDay: Record<string, Record<string, number>> = {};
  for (const r of rows) {
    const type = String(r.event_type);
    const day = dayOf(r.day);
    byType[type] = (byType[type] ?? 0) + n(r.events);
    (perDay[day] ??= {})[type] = n(r.events);
  }
  return { days, byType, perDay };
}

export type Attention = { adminUserId: string; person: string; reason: string; events: number; lastAt: Date; ip: string | null };
/** Who needs a look in the last days: locked, many failures, or a new address. The database checks the actor is an admin. */
export async function signInAttention(actorId: string): Promise<Attention[]> {
  const rows = await db.$queryRaw<Row[]>`SELECT * FROM "prompy_admin_signin_attention"(${actorId}, ${SIGN_IN_DAYS}::integer)`;
  return rows
    .map((r) => ({ adminUserId: String(r.out_admin_user_id), person: String(r.out_person), reason: String(r.out_reason), events: n(r.out_events), lastAt: r.out_last_at as Date, ip: str(r.out_ip) }))
    .sort((a, b) => b.lastAt.getTime() - a.lastAt.getTime());
}

export type StaffSession = { sessionId: string; adminUserId: string; prompyUserId: string; name: string; role: string; createdAt: Date; lastSeenAt: Date; expiresAt: Date; ip: string | null; userAgent: string | null };
/** Staff sessions that have not expired, newest activity first. */
export async function staffSessions(): Promise<StaffSession[]> {
  const rows = await db.$queryRaw<Row[]>`
    SELECT "session_id", "admin_user_id", "prompy_user_id", "name", "role", "created_at", "last_seen_at", "expires_at", "ip_address", "user_agent"
      FROM "admin_staff_sessions" ORDER BY "last_seen_at" DESC, "session_id" LIMIT 200`;
  return rows.map((r) => ({
    sessionId: String(r.session_id), adminUserId: String(r.admin_user_id), prompyUserId: String(r.prompy_user_id), name: String(r.name), role: String(r.role),
    createdAt: r.created_at as Date, lastSeenAt: r.last_seen_at as Date, expiresAt: r.expires_at as Date, ip: str(r.ip_address), userAgent: str(r.user_agent),
  }));
}

export type Change = { changeId: string; at: Date; action: string; actorName: string | null; targetType: string; targetId: string; targetName: string | null };
/** The newest account and staff changes (bans, role changes, sign-outs, revokes). */
export async function recentChanges(limit = 30): Promise<Change[]> {
  const rows = await db.$queryRaw<Row[]>`
    SELECT "change_id", "created_at", "action", "actor_name", "target_type", "target_id", "target_name"
      FROM "admin_security_changes" ORDER BY "created_at" DESC, "change_id" DESC LIMIT ${limit}`;
  return rows.map((r) => ({
    changeId: String(r.change_id), at: r.created_at as Date, action: String(r.action), actorName: str(r.actor_name), targetType: String(r.target_type), targetId: String(r.target_id), targetName: str(r.target_name),
  }));
}

/** Sign-ups per day for the last 30 days with the usual number and the burst flag. Sample accounts (no sign-in method) are left out. */
export async function signups(now: Date): Promise<ReturnType<typeof signupDays>> {
  const since = new Date(now.getTime());
  since.setUTCDate(since.getUTCDate() - (SIGNUP_DAYS - 1 + BURST_BASELINE_DAYS));
  const sinceDay = since.toISOString().slice(0, 10);
  const rows = await db.$queryRaw<Row[]>`
    SELECT (o."created_at" AT TIME ZONE 'UTC')::date AS "day", count(*)::int AS "n"
      FROM "admin_user_overview" o
     WHERE o."created_at" >= (${sinceDay}::date)::timestamp AT TIME ZONE 'UTC'
       AND EXISTS (SELECT 1 FROM "admin_user_login_methods" m WHERE m."user_id" = o."user_id")
     GROUP BY 1`;
  const counts: DayCount[] = rows.map((r) => ({ day: dayOf(r.day), count: n(r.n) }));
  return signupDays(counts, now);
}

export type IpCluster = { ip: string; accounts: number; lastAt: Date; handles: string[] };
/** Addresses where IP_CLUSTER_MIN or more different accounts opened sessions within 24 hours, in the last 7 days. Shared networks look the same. */
export async function ipClusters(now: Date = new Date()): Promise<IpCluster[]> {
  // One cutoff for both the count and the names, so the page never lists accounts the count did not include.
  const since = new Date(now.getTime() - IP_CLUSTER_LOOKBACK_DAYS * 86_400_000);
  const rows = await db.$queryRaw<Row[]>`
    WITH s AS (
      SELECT "ip_address", "user_id", "created_at" FROM "admin_user_sessions"
       WHERE "impersonated_by" IS NULL AND "ip_address" IS NOT NULL AND "ip_address" <> ''
         AND "created_at" >= ${since}::timestamptz
    ), w AS (
      SELECT a."ip_address", a."created_at" AS "at", count(DISTINCT b."user_id")::int AS "accounts"
        FROM s a JOIN s b ON b."ip_address" = a."ip_address"
         AND b."created_at" > a."created_at" - make_interval(hours => ${IP_CLUSTER_WINDOW_HOURS}::integer) AND b."created_at" <= a."created_at"
       GROUP BY a."ip_address", a."created_at"
    )
    SELECT "ip_address", max("accounts")::int AS "accounts", (array_agg("at" ORDER BY "accounts" DESC, "at" DESC))[1] AS "last_at"
      FROM w GROUP BY "ip_address" HAVING max("accounts") >= ${IP_CLUSTER_MIN}::integer
     ORDER BY 2 DESC, 3 DESC LIMIT 20`;
  const clusters: IpCluster[] = [];
  for (const r of rows) {
    const lastAt = r.last_at as Date;
    const people = await db.$queryRaw<{ handle: string | null; user_id: string }[]>`
      SELECT DISTINCT o."user_id", o."handle" FROM "admin_user_sessions" s JOIN "admin_user_overview" o ON o."user_id" = s."user_id"
       WHERE s."ip_address" = ${String(r.ip_address)} AND s."impersonated_by" IS NULL
         AND s."created_at" >= ${since}::timestamptz
         AND s."created_at" > ${lastAt}::timestamptz - make_interval(hours => ${IP_CLUSTER_WINDOW_HOURS}::integer) AND s."created_at" <= ${lastAt}::timestamptz
       ORDER BY 2 LIMIT 10`;
    clusters.push({ ip: String(r.ip_address), accounts: n(r.accounts), lastAt, handles: people.map((p) => p.handle ?? p.user_id.slice(0, 8)) });
  }
  return clusters;
}

export type ManySessions = { userId: string; handle: string | null; sessions: number };
/** Accounts with MANY_SESSIONS_MIN or more active sessions. */
export async function manySessions(): Promise<ManySessions[]> {
  const rows = await db.$queryRaw<Row[]>`
    SELECT s."user_id", o."handle", count(*)::int AS "sessions"
      FROM "admin_user_sessions" s JOIN "admin_user_overview" o ON o."user_id" = s."user_id"
     WHERE s."is_active" AND s."impersonated_by" IS NULL
     GROUP BY s."user_id", o."handle" HAVING count(*) >= ${MANY_SESSIONS_MIN}::integer
     ORDER BY 3 DESC, 1 LIMIT 20`;
  return rows.map((r) => ({ userId: String(r.user_id), handle: str(r.handle), sessions: n(r.sessions) }));
}

/** How many things currently need a look, for the overview tile: attention entries, every burst day the Security page shows (the last 30 days), address clusters and many-session accounts. */
export async function flagCount(actorId: string, now: Date): Promise<number> {
  const [attention, days, clusters, many] = await Promise.all([signInAttention(actorId), signups(now), ipClusters(now), manySessions()]);
  const bursts = days.filter((d) => d.burst).length;
  return attention.length + bursts + clusters.length + many.length;
}

export { FAILURES_MIN };
