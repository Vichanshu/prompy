import "server-only";
import { db } from "@/lib/db";

/** The shared client, or a transaction's, so a count can commit with other work. */
type Client = Pick<typeof db, "$queryRaw">;

// Fixed-window counters in the api_rate_limit table, shared across server
// instances. Used by search (per user, and the daily embedding budget) and
// starring.

/**
 * Adds `amount` to a fixed-window counter and returns the new total, in one
 * atomic statement, so parallel requests can never both slip under a limit.
 * Windows are aligned to the epoch (whole minutes, whole UTC days).
 */
export async function addToWindow(
  key: string,
  windowSeconds: number,
  amount = 1,
  client: Client = db,
): Promise<number> {
  const rows = await client.$queryRaw<{ count: number }[]>`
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

/**
 * Adds `amount` to a rolling window anchored to the first hit in that window
 * (timezone-independent). Once `windowSeconds` have elapsed since that first
 * hit, the next call starts a fresh window at CURRENT_TIMESTAMP. Atomic, so
 * parallel requests serialize on the key row and cannot both slip under a cap.
 */
export async function addToAnchoredWindow(
  key: string,
  windowSeconds: number,
  amount = 1,
  client: Client = db,
): Promise<{ count: number; windowStart: Date }> {
  const rows = await client.$queryRaw<{ count: number; window_start: Date }[]>`
    INSERT INTO "api_rate_limit" ("key", "window_start", "count")
    VALUES (${key}, CURRENT_TIMESTAMP, ${amount})
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE
        WHEN "api_rate_limit"."window_start" + make_interval(secs => ${windowSeconds}) > CURRENT_TIMESTAMP
        THEN "api_rate_limit"."count" + EXCLUDED."count"
        ELSE EXCLUDED."count"
      END,
      "window_start" = CASE
        WHEN "api_rate_limit"."window_start" + make_interval(secs => ${windowSeconds}) > CURRENT_TIMESTAMP
        THEN "api_rate_limit"."window_start"
        ELSE CURRENT_TIMESTAMP
      END
    RETURNING "count", "window_start"`;
  const row = rows[0];
  return {
    count: Number(row?.count ?? 0),
    windowStart: row?.window_start ?? new Date(),
  };
}

/** The current total of a window without adding to it. */
export async function readWindow(key: string, windowSeconds: number, client: Client = db): Promise<number> {
  const rows = await client.$queryRaw<{ count: number }[]>`
    SELECT "count" FROM "api_rate_limit"
     WHERE "key" = ${key}
       AND "window_start" = date_bin(make_interval(secs => ${windowSeconds}), CURRENT_TIMESTAMP, TIMESTAMPTZ 'epoch')`;
  return Number(rows[0]?.count ?? 0);
}

/** Deletes counters from finished windows. */
export async function pruneRateLimits(): Promise<number> {
  return db.$executeRaw`
    DELETE FROM "api_rate_limit" WHERE "window_start" < CURRENT_TIMESTAMP - INTERVAL '2 days'`;
}
