import "server-only";
import { db } from "@/lib/db";
import { Prisma } from "@/lib/generated/prisma/client";
import { logServerError } from "../log";
import { collectionOn } from "./settings";
import { markIncomplete, utcDay } from "./store";

/**
 * The daily job (issue #103): turns a finished UTC day into totals, then deletes
 * what is past its time. docs/analytics.md says what every metric means.
 */

export const RAW_DAYS = 30;
export const MEMBER_DAYS = 400;
/** Longest list kept for one day of one metric, such as prompts or campaign names. */
const MAX_LABELS = 500;
/** Weekly sign-up groups are followed for this many weeks. */
const RETENTION_WEEKS = 12;

const DAY_MS = 86_400_000;
const addDays = (day: string, days: number) => utcDay(new Date(Date.parse(day) + days * DAY_MS));

/** `SELECT metric, dimension, label, total` counting the rows of `from`, all together and by each dimension. */
function counted(metric: string, from: Prisma.Sql, by: Record<string, string> = {}, total = "count(*)") {
  const name = Prisma.raw(`'${metric}'`);
  const sum = Prisma.raw(total);
  return [
    Prisma.sql`SELECT ${name}, '', '', ${sum} FROM ${from}`,
    ...Object.entries(by).map(([dimension, column]) => {
      const label = Prisma.raw(`coalesce(${column}, 'unknown')`);
      return Prisma.sql`(SELECT ${name}, ${Prisma.raw(`'${dimension}'`)}, ${label}, ${sum} FROM ${from}
        GROUP BY ${label} ORDER BY ${sum} DESC, ${label} LIMIT ${MAX_LABELS})`;
    }),
  ];
}
const events = (name: string, where = "true") => Prisma.raw(`(SELECT * FROM ev WHERE "name" = '${name}' AND ${where}) x`);
/** Prompt numbers leave out what a creator does with their own prompts. */
const OTHERS = `NOT "is_own" AND "prompt_id" IS NOT NULL`;

const ACCOUNTS = Prisma.raw(`
  SELECT u."id", (u."created_at" AT TIME ZONE 'UTC')::date AS "joined", u."created_at", u."email_verified" FROM "user" u
   WHERE NOT EXISTS (SELECT 1 FROM unnest(string_to_array(coalesce(u."role", 'user'), ',')) r WHERE btrim(r) NOT IN ('user', ''))`);

/** One statement that yields every total of the day. */
function totalsOf(day: string): Prisma.Sql {
  const d = Prisma.sql`${day}::date`;
  const rows = [
    ...counted("page_views", events("page_view"), {
      area: `CASE WHEN "route" IN ('/', '/privacy') OR "route" LIKE '/auth%' THEN 'public' ELSE 'app' END`, route: `"route"`,
      device: `"device"`, browser: `"browser"`, os: `"os"`, country: `"country"`,
    }),
    ...counted("visitors", events("page_view"), { device: `"device"`, country: `"country"` }, `count(DISTINCT "visitor_key")`),

    ...counted("sessions", Prisma.raw("sessions x"), {
      channel: "channel", referrer: "referrer_host", source: "utm_source", medium: "utm_medium", campaign: "utm_campaign",
      landing: "landing", exit: "exit", device: "device",
    }),
    // Average length = timed_session_seconds / timed_sessions. A session with one event has no length.
    ...counted("timed_sessions", Prisma.raw("(SELECT * FROM sessions WHERE events > 1) x")),
    ...counted("timed_session_seconds", Prisma.raw("(SELECT * FROM sessions WHERE events > 1) x"), {}, "coalesce(sum(seconds), 0)"),

    ...counted("sign_ins", events("sign_in"), { method: `"props"->>'method'` }),
    ...counted("signups", Prisma.raw("signups x"), { channel: "channel", referrer: "referrer_host", source: "utm_source", campaign: "utm_campaign", landing: "route" }),

    ...[1, 7, 30].map((days) => Prisma.sql`SELECT ${Prisma.raw(`'active_members_${days}'`)}, '', '', count(DISTINCT m."user_id")
      FROM "analytics_member_day" m WHERE m."day" > ${d} - ${days}::int AND m."day" <= ${d}`),
    Prisma.sql`SELECT 'returning_members', '', '', count(*) FROM "analytics_member_day" m WHERE m."day" = ${d}
      AND EXISTS (SELECT 1 FROM "analytics_member_day" p WHERE p."user_id" = m."user_id" AND p."day" < ${d})`,

    ...counted("searches", events("search_performed"), { place: `"props"->>'place'`, results: `"props"->>'results'`, mode: `"props"->>'mode'` }),
    ...counted("text_searches", events("search_performed", `("props"->>'hasText')::boolean`)),
    ...counted("text_searches_empty", events("search_performed", `("props"->>'hasText')::boolean AND "props"->>'results' = '0'`)),
    ...counted("searches_opened", events("search_performed", `EXISTS (SELECT 1 FROM ev v WHERE v."name" = 'page_view' AND v."search_id" = ev."search_id" AND v."member_key" = ev."member_key")`)),
    Prisma.sql`SELECT 'searches', 'filter', f, count(*) FROM ev, jsonb_array_elements_text(coalesce("props"->'filters', '[]')) f
      WHERE "name" = 'search_performed' GROUP BY f`,

    ...counted("prompt_views", events("page_view", OTHERS), { prompt: `"prompt_id"::text`, from: `"props"->>'from'` }),
    ...counted("hub_views", events("page_view", `"hub_id" IS NOT NULL`), { hub: `"hub_id"::text` }),
    ...counted("prompt_copies", events("prompt_copied", OTHERS), { prompt: `"prompt_id"::text`, part: `"props"->>'part'` }),
    ...counted("stars_added", events("star_changed", `${OTHERS} AND "props"->>'change' = 'added'`), { prompt: `"prompt_id"::text` }),
    ...counted("stars_removed", events("star_changed", `${OTHERS} AND "props"->>'change' = 'removed'`), { prompt: `"prompt_id"::text` }),
    // One row per person and prompt, so a rate never counts the same person twice for one prompt.
    ...counted("prompt_viewers", Prisma.raw("viewers x"), { prompt: "prompt" }),
    ...counted("prompt_viewers_copied", Prisma.raw("(SELECT * FROM viewers WHERE copied) x"), { prompt: "prompt" }),
    ...counted("prompt_viewers_starred", Prisma.raw("(SELECT * FROM viewers WHERE starred) x"), { prompt: "prompt" }),

    ...counted("submissions", events("prompt_submitted"), { kind: `"props"->>'submission'`, access: `"props"->>'access'` }),
    ...counted("library_actions", events("library_action"), { action: `"props"->>'action'` }),
    ...counted("client_errors", events("client_error"), { kind: `"props"->>'error'`, route: `"route"` }),
    ...counted("server_errors", events("server_error"), { kind: `"props"->>'error'`, route: `"route"` }),

    // 75th percentile: milliseconds, or thousandths for the layout shift score.
    ...["", "_device", "_route"].flatMap((suffix) => {
      const label = Prisma.raw(suffix ? `coalesce("${suffix.slice(1)}", 'unknown')` : "''");
      const dimension = Prisma.sql`lower("props"->>'vital') || ${Prisma.raw(`'${suffix}'`)}`;
      const group = Prisma.raw(suffix ? "GROUP BY 2, 3" : "GROUP BY 2");
      return [
        Prisma.sql`SELECT 'vital_p75', ${dimension}, ${label}, round((percentile_cont(0.75) WITHIN GROUP (ORDER BY
          ("props"->>'amount')::float8 * CASE WHEN "props"->>'vital' = 'CLS' THEN 1000 ELSE 1 END))::numeric)
          FROM ev WHERE "name" = 'web_vital' ${group}`,
        Prisma.sql`SELECT 'vital_samples', ${dimension}, ${label}, count(*) FROM ev WHERE "name" = 'web_vital' ${group}`,
      ];
    }),

    // Members who joined 7 days before this day, now that their first 7 days are over.
    Prisma.sql`SELECT 'activation_members', '', '', count(*) FROM newcomers`,
    Prisma.sql`SELECT 'activated_members', '', '', count(*) FROM newcomers n WHERE n."copied_in_first_week"
      OR EXISTS (SELECT 1 FROM "prompt" p WHERE p."owner_id" = n."id" AND p."created_at" < n."created_at" + interval '7 days')`,

    // On Sundays: for each weekly sign-up group (labelled by its Monday), who was active in the week that just ended.
    Prisma.sql`SELECT 'retention_members', 'week_' || w."week", w."monday"::text, w."members" FROM weeks w`,
    Prisma.sql`SELECT 'retained_members', 'week_' || w."week", w."monday"::text, w."active" FROM weeks w`,
  ];

  return Prisma.sql`
    WITH ev AS MATERIALIZED (SELECT * FROM "analytics_event" WHERE "day" = ${d}),
    accounts AS MATERIALIZED (${ACCOUNTS}),
    gaps AS (
      SELECT ev.*, CASE WHEN "at" - lag("at") OVER (PARTITION BY "visitor_key" ORDER BY "at", "id") < interval '30 minutes' THEN 0 ELSE 1 END AS "starts"
        FROM ev WHERE "name" <> 'server_error'),
    numbered AS (SELECT gaps.*, sum("starts") OVER (PARTITION BY "visitor_key" ORDER BY "at", "id") AS "session" FROM gaps),
    spans AS (
      SELECT "visitor_key", "session", count(*) AS "events", extract(epoch FROM max("at") - min("at")) AS "seconds"
        FROM numbered GROUP BY 1, 2),
    firsts AS (
      SELECT DISTINCT ON ("visitor_key", "session") "visitor_key", "session", "referrer_host", "utm_source", "utm_medium", "utm_campaign",
             "device", coalesce("props"->>'intended', "route") AS "landing"
        FROM numbered WHERE "name" = 'page_view' ORDER BY "visitor_key", "session", "at", "id"),
    lasts AS (
      SELECT DISTINCT ON ("visitor_key", "session") "visitor_key", "session", "route" AS "exit"
        FROM numbered WHERE "name" = 'page_view' ORDER BY "visitor_key", "session", "at" DESC, "id" DESC),
    sessions AS (
      SELECT s.*, f."utm_source", f."utm_medium", f."utm_campaign", f."referrer_host", f."device", f."landing", l."exit",
             CASE WHEN coalesce(f."utm_source", f."utm_medium", f."utm_campaign") IS NOT NULL THEN 'campaign'
                  WHEN f."referrer_host" IS NOT NULL THEN 'referral' ELSE 'direct' END AS "channel"
        FROM spans s JOIN firsts f USING ("visitor_key", "session") JOIN lasts l USING ("visitor_key", "session")),
    signups AS (
      SELECT s."route", s."referrer_host", s."utm_source", s."utm_campaign",
             CASE WHEN s."route" IS NULL THEN 'unknown'
                  WHEN coalesce(s."utm_source", s."utm_medium", s."utm_campaign") IS NOT NULL THEN 'campaign'
                  WHEN s."referrer_host" IS NOT NULL THEN 'referral' ELSE 'direct' END AS "channel"
        FROM accounts a LEFT JOIN "analytics_signup_source" s ON s."user_id" = a."id" WHERE a."joined" = ${d}),
    viewers AS (
      SELECT v."prompt_id"::text AS "prompt",
             EXISTS (SELECT 1 FROM ev c WHERE c."name" = 'prompt_copied' AND c."prompt_id" = v."prompt_id" AND c."member_key" = v."member_key") AS "copied",
             EXISTS (SELECT 1 FROM ev c WHERE c."name" = 'star_changed' AND c."props"->>'change' = 'added'
                        AND c."prompt_id" = v."prompt_id" AND c."member_key" = v."member_key") AS "starred"
        FROM (SELECT DISTINCT "prompt_id", "member_key" FROM ev
               WHERE "name" = 'page_view' AND "prompt_id" IS NOT NULL AND "member_key" IS NOT NULL AND NOT "is_own") v),
    newcomers AS (
      SELECT a."id", a."created_at", s."copied_in_first_week" FROM accounts a JOIN "analytics_signup_source" s ON s."user_id" = a."id"
       WHERE a."joined" = ${d} - 7 AND a."email_verified"),
    weeks AS (
      SELECT g."monday", (date_trunc('week', ${d}::timestamp)::date - g."monday") / 7 AS "week", count(*) AS "members",
             count(*) FILTER (WHERE EXISTS (SELECT 1 FROM "analytics_member_day" m
                WHERE m."user_id" = g."id" AND m."day" BETWEEN date_trunc('week', ${d}::timestamp)::date AND ${d})) AS "active"
        FROM (SELECT a."id", date_trunc('week', a."joined"::timestamp)::date AS "monday" FROM accounts a WHERE a."email_verified") g
       WHERE extract(isodow FROM ${d}) = 7
         AND g."monday" BETWEEN date_trunc('week', ${d}::timestamp)::date - ${RETENTION_WEEKS * 7}::int AND date_trunc('week', ${d}::timestamp)::date
       GROUP BY g."monday")
    ${Prisma.join(rows, " UNION ALL ")}`;
}

/** Replaces the day's totals in one transaction: a second run gives the same rows, and a failure keeps the old ones. */
export async function buildDay(day: string): Promise<void> {
  const ended = addDays(day, 1);
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('analytics_daily'))`;
    await tx.$executeRaw`DELETE FROM "analytics_daily" WHERE "day" = ${day}::date`;
    await tx.$executeRaw`
      INSERT INTO "analytics_daily" ("day", "metric", "dimension", "label", "total")
      SELECT ${day}::date, t.* FROM (${totalsOf(day)}) t ("metric", "dimension", "label", "total")`;
    // A mark made after the day ended came from a failed run, and this run repaired it. One made during
    // the day means events were lost for good, so it stays.
    await tx.$executeRaw`
      DELETE FROM "analytics_status" WHERE "day" = ${day}::date AND "kind" = 'incomplete'
         AND "at" >= ${ended}::date::timestamp AT TIME ZONE 'UTC'`;
  }, { maxWait: 10_000, timeout: 30_000 });
}

/**
 * Finished days to build, oldest first: yesterday, any day whose totals are
 * missing, and any day a failed run marked. A day past the usual 30 is still
 * built while its events exist, so a long failure cannot strand them. A day
 * collection was off gets no totals, so the dashboard can say "not available"
 * instead of zero.
 */
async function daysToBuild(today: string, on: boolean): Promise<string[]> {
  const rows = await db.$queryRaw<{ day: string }[]>`
    WITH days AS (
      SELECT g::date AS "day" FROM generate_series(${addDays(today, -RAW_DAYS)}::date, ${today}::date - 1, interval '1 day') g
      UNION SELECT "day" FROM "analytics_event" WHERE "day" < ${today}::date - ${RAW_DAYS}::int)
    SELECT d."day"::text AS "day" FROM days d
     WHERE (d."day" = ${today}::date - 1
            OR NOT EXISTS (SELECT 1 FROM "analytics_daily" t WHERE t."day" = d."day" AND t."metric" = 'page_views')
            -- A mark made after the day ended is from a failed run, which can be repaired while the events exist.
            OR (EXISTS (SELECT 1 FROM "analytics_event" e WHERE e."day" = d."day")
                AND EXISTS (SELECT 1 FROM "analytics_status" f WHERE f."day" = d."day" AND f."kind" = 'incomplete'
                              AND f."at" >= (d."day" + 1)::timestamp AT TIME ZONE 'UTC')))
       AND (EXISTS (SELECT 1 FROM "analytics_event" e WHERE e."day" = d."day")
            OR (${on} AND 'started' = (SELECT s."kind" FROM "analytics_status" s
                  WHERE s."kind" IN ('started', 'stopped') AND s."day" <= d."day" ORDER BY s."at" DESC LIMIT 1)))
     ORDER BY d."day"`;
  return rows.map((row) => row.day);
}

/** Deletes what is past its time. Raw events of a day without totals are kept for the next run. */
async function prune(today: string) {
  const prunedEvents = await db.$executeRaw`
    DELETE FROM "analytics_event" e WHERE e."day" < ${today}::date - ${RAW_DAYS}::int
       AND EXISTS (SELECT 1 FROM "analytics_daily" t WHERE t."day" = e."day" AND t."metric" = 'page_views')`;
  const prunedMemberDays = await db.$executeRaw`
    DELETE FROM "analytics_member_day" WHERE "day" < ${today}::date - ${MEMBER_DAYS}::int`;
  // A salt only makes keys for its own day, so every earlier one can go.
  const prunedSalts = await db.$executeRaw`DELETE FROM "analytics_salt" WHERE "day" < ${today}::date`;
  return { prunedEvents, prunedMemberDays, prunedSalts };
}

/** Notes once that collection was switched off, so a quiet day is not read as zero visitors. */
const noteStopped = (today: string) => db.$executeRaw`
  INSERT INTO "analytics_status" ("day", "kind")
  SELECT ${today}::date, 'stopped'
   WHERE 'started' = (SELECT "kind" FROM "analytics_status" WHERE "kind" IN ('started', 'stopped') ORDER BY "at" DESC LIMIT 1)
  ON CONFLICT ("day", "kind") DO UPDATE SET "at" = CURRENT_TIMESTAMP`;

export async function runDailyAnalytics(deadline: number, now = new Date(), build: (day: string) => Promise<void> = buildDay) {
  const today = utcDay(now);
  const on = collectionOn(process.env);
  if (!on) await noteStopped(today);
  const days = await daysToBuild(today, on);
  const totals = { claimed: 0, done: 0, retried: 0, failed: 0, budgetReached: false };
  for (const day of days) {
    if (Date.now() >= deadline) {
      totals.budgetReached = true;
      break;
    }
    totals.claimed += 1;
    try {
      await build(day);
      totals.done += 1;
    } catch (error) {
      totals.failed += 1;
      logServerError("analytics daily totals error", error);
      await markIncomplete(day);
    }
  }
  return { totals, pruned: await prune(today) };
}
