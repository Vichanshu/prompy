import "server-only";

import { db } from "@/lib/db";

import { overLimit, type Limit } from "../../auth/policy";
import { sha256 } from "./hash";

/**
 * Counts one request against a fixed window kept in the database, so the limit
 * holds across server instances. The id is hashed, so no email or address is
 * stored. Returns true while the request is within the limit.
 */
export async function withinLimit(scope: string, id: string, limit: Limit, now: Date = new Date()): Promise<boolean> {
  const key = `${scope}:${sha256(id)}`;
  const at = BigInt(now.getTime());
  const windowStart = at - BigInt(limit.windowSeconds * 1000);
  const rows = await db.$queryRaw<{ count: number }[]>`
    INSERT INTO "admin_rate_limit" ("id", "key", "count", "last_request")
    VALUES (gen_random_uuid()::text, ${key}, 1, ${at})
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN "admin_rate_limit"."last_request" < ${windowStart} THEN 1 ELSE "admin_rate_limit"."count" + 1 END,
      "last_request" = CASE WHEN "admin_rate_limit"."last_request" < ${windowStart} THEN ${at} ELSE "admin_rate_limit"."last_request" END
    RETURNING "count"`;
  return !overLimit(Number(rows[0]?.count ?? 1), limit);
}
