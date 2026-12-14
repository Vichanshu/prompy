import "server-only";
import { db } from "@/lib/db";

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
