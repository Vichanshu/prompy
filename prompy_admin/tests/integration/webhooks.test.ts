/** The webhook log through the same server code the page calls, against a Neon TEST branch. */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import pg from "pg";

process.env.ADMIN_AUTH_SECRET = "test-secret-".padEnd(48, "x");
process.env.ADMIN_URL = "http://localhost:3100";
process.env.ADMIN_DB_ENVIRONMENT = "test";

const url = process.env.DATABASE_URL;
if (!url || /ep-curly-mode/.test(url) || /ep-curly-mode/.test(process.env.FIXTURE_DATABASE_URL ?? "")) throw new Error("Set DATABASE_URL to a Neon TEST branch.");

const { db } = await import("@/lib/db");
const server = await import("@/lib/server/webhooks");

const pool = new pg.Pool({ connectionString: process.env.FIXTURE_DATABASE_URL ?? url, max: 2 });
const tag = `wh${Date.now().toString(36)}`;

describe("webhook log", () => {
  before(async () => {
    for (let i = 0; i < 2; i++) {
      await pool.query(
        `INSERT INTO "payment_webhook_event" ("id", "provider", "event_id", "event_type", "payload", "status", "error", "received_at")
         VALUES (uuidv7(), 'cashfree', $1, $2, '{"secret":"x"}', 'failed', 'unknown_order', now() + make_interval(secs => $3))`,
        [`${tag}-${i}`, `${tag}-type-${i}`, i],
      );
    }
  });
  after(async () => {
    await pool.query(`DELETE FROM "payment_webhook_event" WHERE "event_id" LIKE $1`, [`${tag}%`]);
    await pool.end();
    await db.$disconnect();
  });

  it("lists failures newest first without the payload, and pages after a row", async () => {
    const { rows } = await server.listWebhooks("failed", null);
    const [first, second] = rows.filter((row) => row.eventType.startsWith(tag));
    assert.deepEqual([first.eventType, second.eventType], [`${tag}-type-1`, `${tag}-type-0`]);
    assert.ok(!JSON.stringify(rows).includes("secret"));
    const rest = await server.listWebhooks("failed", { at: first.receivedAt.toISOString(), id: first.eventRowId });
    assert.equal(rest.rows[0].eventRowId, second.eventRowId);
    assert.ok(((await server.webhookCounts()).failed ?? 0) >= 2);
  });
});
