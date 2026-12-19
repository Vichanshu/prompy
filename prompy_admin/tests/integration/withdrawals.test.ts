/**
 * Withdrawals through the same server code the pages call, against a Neon TEST branch.
 * Ledger rows are append-only, so this test's rows stay on the branch.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import pg from "pg";

process.env.ADMIN_AUTH_SECRET = "test-secret-".padEnd(48, "x");
process.env.ADMIN_URL = "http://localhost:3100";
process.env.ADMIN_DB_ENVIRONMENT = "test";

const url = process.env.DATABASE_URL;
if (!url || /ep-curly-mode/.test(url) || /ep-curly-mode/.test(process.env.FIXTURE_DATABASE_URL ?? "")) throw new Error("Set DATABASE_URL to a Neon TEST branch.");

const { db } = await import("@/lib/db");
const server = await import("@/lib/server/withdrawals");
const { withdrawalErrorKey } = await import("@/lib/withdrawals/rules");

const pool = new pg.Pool({ connectionString: process.env.FIXTURE_DATABASE_URL ?? url, max: 2 });
const tag = `wd${Date.now().toString(36)}`;
const U = { creator: `${tag}-creator`, admin: `${tag}-admin`, reviewer: `${tag}-rev` };
const refusal = (promise: Promise<unknown>) => promise.then(() => "", (error: unknown) => withdrawalErrorKey(error) ?? String((error as Error).message));
let walletId = "";
let openId = "";

const entry = (kind: string, amount: number, key: string) =>
  pool.query(`INSERT INTO "wallet_entry" ("id", "wallet_id", "bucket", "kind", "amount_minor", "reference", "idempotency_key") VALUES (uuidv7(), $1, 'earnings', $2::"WalletEntryKind", $3, $4, $4)`, [walletId, kind, amount, key]);
const earnings = async () => (await server.getWallet(U.creator)).earningsMinor;

async function request(amount: number) {
  const id = (await pool.query(`INSERT INTO "withdrawal" ("user_id", "amount_minor", "payout_sealed", "payout_masked") VALUES ($1, $2, 'v1.x', 'UPI a') RETURNING "id"`, [U.creator, amount])).rows[0].id as string;
  await entry("withdrawal_hold", -amount, `withdrawal-hold:${id}`);
  return id;
}
const act = async (id: string, actorId = U.admin) => ({ actorId, id, expected: (await server.getWithdrawal(id))!.updatedAt });

describe("staff withdrawal actions", () => {
  before(async () => {
    for (const [key, id] of Object.entries(U)) {
      await pool.query(`INSERT INTO "user" ("id", "name", "email", "email_verified", "role", "updated_at") VALUES ($1, $1, $2, true, $3, now())`,
        [id, `${id}@withdrawal-test.invalid`, key === "admin" ? "admin" : key === "reviewer" ? "reviewer" : "user"]);
    }
    walletId = (await pool.query(`INSERT INTO "wallet" ("id", "user_id") VALUES (uuidv7(), $1) RETURNING "id"`, [U.creator])).rows[0].id as string;
    await entry("sale", 100_000, `${tag}-sale`);
  });
  after(async () => {
    await pool.end();
    await db.$disconnect();
  });

  it("refuses reviewers, stale pages and paying before approval", async () => {
    const id = await request(20_000);
    assert.match(await refusal(server.approveWithdrawal(await act(id, U.reviewer))), /prompy_admin/);
    assert.equal(await refusal(server.approveWithdrawal({ ...(await act(id)), expected: new Date(0) })), "withdrawal_stale");
    assert.equal(await refusal(server.payWithdrawal({ ...(await act(id)), reference: `UTR-${tag}` })), "withdrawal_state");
    await server.approveWithdrawal(await act(id));
    await server.payWithdrawal({ ...(await act(id)), reference: `UTR-${tag}` });
    assert.equal((await server.getWithdrawal(id))!.status, "paid");
    assert.equal(await refusal(server.rejectWithdrawal({ ...(await act(id)), reason: "too late" })), "withdrawal_state");
  });

  it("returns the money on rejection and never reuses a reference", async () => {
    const before = await earnings();
    const rejected = await request(15_000);
    assert.equal(await earnings(), before - 15_000);
    await server.rejectWithdrawal({ ...(await act(rejected)), reason: "Name does not match" });
    assert.equal(await earnings(), before);

    const again = await request(15_000);
    openId = again;
    await server.approveWithdrawal(await act(again));
    assert.equal(await refusal(server.payWithdrawal({ ...(await act(again)), reference: `utr-${tag}` })), "withdrawal_reference_used");
  });

  it("logs every reveal and refuses a non-admin creator", async () => {
    const id = openId;
    assert.equal((await server.revealSealedPayout(U.admin, id)).sealed, "v1.x");
    const logged = await pool.query(`SELECT count(*)::int AS n FROM "audit_log" WHERE "action" = 'withdrawal.reveal' AND "target_id" = $1`, [id]);
    assert.equal(logged.rows[0].n, 1);
    await assert.rejects(server.revealSealedPayout(U.creator, id));
  });

  it("lets an admin handle their own request and marks it", async () => {
    const id = openId;
    await pool.query(`UPDATE "user" SET "role" = 'admin' WHERE "id" = $1`, [U.creator]);
    await server.revealSealedPayout(U.creator, id);
    await server.payWithdrawal({ ...(await act(id, U.creator)), reference: `OWN-${tag}` });
    const marked = await pool.query(`SELECT count(*)::int AS n FROM "audit_log" WHERE "actor_id" = $1 AND "target_id" = $2 AND "data" ->> 'ownRequest' = 'true'`, [U.creator, id]);
    assert.equal(marked.rows[0].n, 2);
  });

  it("reads top-ups and eligibility", async () => {
    await server.listTopUps(0);
    assert.equal(await server.getDisputeFlags(U.creator), null);
    const page = await server.listWithdrawals("paid", null);
    const last = page.rows.at(-1)!;
    const rest = await server.listWithdrawals("paid", { at: last.requestedAt.toISOString(), id: last.withdrawalId });
    assert.ok(rest.rows.every((row) => row.requestedAt >= last.requestedAt && row.withdrawalId !== last.withdrawalId));
    assert.deepEqual(await server.getEligibility(U.creator), { stars: 0, publishedFree: 0 });
  });
});
