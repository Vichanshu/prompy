import "server-only";
import { db } from "@/lib/db";

/**
 * Adds `amount` to a fixed-window counter and returns the new total, in one
 * atomic statement, so parallel requests can never both slip under a limit.
 * Windows are aligned to the epoch (whole minutes, whole UTC days).
 */
export async function addToWindow(
  key: string,
  windowSeconds: number,
  amount = 1,
): Promise<number> {
  const rows = await db.$queryRaw<{ count: number }[]>`
    INSERT INTO "api_rate_limit" ("key", "window_start", "count")
    VALUES (
      ${key},
      date_bin(make_interval(secs => ${windowSeconds}), CURRENT_TIMESTAMP, TIMESTAMPTZ 'epoch'),
      ${amount}
    )
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN "api_rate_limit"."window_start" = EXCLUDED."window_start"
                     THEN "api_rate_limit"."count" + EXCLUDED."count"
                     ELSE EXCLUDED."count" END,
      "window_start" = EXCLUDED."window_start"
    RETURNING "count"`;
  return Number(rows[0]?.count ?? 0);
}

/** The current total of a window without adding to it. */
export async function readWindow(key: string, windowSeconds: number): Promise<number> {
  const rows = await db.$queryRaw<{ count: number }[]>`
    SELECT "count" FROM "api_rate_limit"
     WHERE "key" = ${key}
       AND "window_start" = date_bin(make_interval(secs => ${windowSeconds}), CURRENT_TIMESTAMP, TIMESTAMPTZ 'epoch')`;
  return Number(rows[0]?.count ?? 0);
}

const DAY = 86_400;
const BUDGET_KEY = "search:embed-tokens";

/**
 * Reserves `tokens` from today's embedding budget in one atomic statement.
 * Returns false, reserving nothing, when that would go over `limit`. There
 * is no separate refund, so a refusal can never subtract from another
 * window's reservations.
 */
export async function reserveEmbeddingBudget(tokens: number, limit: number): Promise<boolean> {
  if (tokens > limit) return false;
  const rows = await db.$queryRaw<{ count: number }[]>`
    INSERT INTO "api_rate_limit" ("key", "window_start", "count")
    VALUES (
      ${BUDGET_KEY},
      date_bin(make_interval(secs => ${DAY}), CURRENT_TIMESTAMP, TIMESTAMPTZ 'epoch'),
      ${tokens}
    )
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN "api_rate_limit"."window_start" = EXCLUDED."window_start"
                     THEN "api_rate_limit"."count" + EXCLUDED."count"
                     ELSE EXCLUDED."count" END,
      "window_start" = EXCLUDED."window_start"
    WHERE "api_rate_limit"."window_start" <> EXCLUDED."window_start"
       OR "api_rate_limit"."count" + EXCLUDED."count" <= ${limit}
    RETURNING "count"`;
  return rows.length > 0;
}

/** Deletes counters from finished windows. */
export async function pruneRateLimits(): Promise<number> {
  return db.$executeRaw`
    DELETE FROM "api_rate_limit" WHERE "window_start" < CURRENT_TIMESTAMP - INTERVAL '2 days'`;
}
