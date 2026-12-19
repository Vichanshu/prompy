/**
 * Orders, entitlements and purchase history through the same server code the pages call,
 * against a Neon TEST branch (never production). Run: DATABASE_URL=<test branch> npm run test:db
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
const orders = await import("@/lib/server/orders");
const { ORDER_STATUSES, orderErrorKey, parseOrderFilters } = await import("@/lib/orders/rules");

const pool = new pg.Pool({ connectionString: process.env.FIXTURE_DATABASE_URL ?? url, max: 4 });
const tag = `od${Date.now().toString(36)}`;
const U = { owner: `${tag}-owner`, reviewer: `${tag}-rev`, admin: `${tag}-adm`, admin2: `${tag}-adm2`, b1: `${tag}-b1`, b2: `${tag}-b2`, b3: `${tag}-b3`, b4: `${tag}-b4` };
const roleOf: Record<string, string> = { [U.reviewer]: "reviewer", [U.admin]: "admin", [U.admin2]: "admin" };
const handle = (id: string) => `h${tag}${id.slice(-3)}`.replace(/[^a-z0-9]/gi, "").toLowerCase().slice(0, 20);
const P: Record<string, string> = {};
const REV: Record<string, string> = {};
const O: Record<string, string> = {};
const E: Record<string, string> = {};
const refusal = (promise: Promise<unknown>) => promise.then(() => "", (error: unknown) => orderErrorKey(error) ?? String((error as Error).message));
const filters = (params: Record<string, string>) => parseOrderFilters(params);

/** Later gateway migrations add NOT NULL columns; fill them only when this database has them. */
const hasColumn = async (table: string, column: string) =>
  (await pool.query(`SELECT 1 FROM information_schema.columns WHERE table_name = $1 AND column_name = $2`, [table, column])).rowCount === 1;
let orderExtras = false;
let paymentProvider = false;

async function prompt(label: string) {
  const id = (await pool.query(`INSERT INTO "prompt" ("id", "slug", "owner_id", "updated_at") VALUES (uuidv7(), $1, $2, now()) RETURNING "id"`, [`${tag}-${label}`, U.owner])).rows[0].id as string;
  const rev = (await pool.query(`INSERT INTO "prompt_revision" ("id", "prompt_id", "version", "title", "summary", "updated_at") VALUES (uuidv7(), $1, 1, $2, 's', now()) RETURNING "id"`, [id, `Title ${label}`])).rows[0].id as string;
  await pool.query(`UPDATE "prompt" SET "status" = 'submitted', "visibility" = 'public' WHERE "id" = $1`, [id]);
  await pool.query(`UPDATE "prompt_revision" SET "state" = 'submitted', "submitted_at" = now() WHERE "id" = $1`, [rev]);
  await pool.query(`SELECT "prompy_review_approve"($1, $2, NULL)`, [rev, U.admin]);
  P[label] = id;
  REV[label] = rev;
  return id;
}

/** An order made the way checkout and the webhook do: created, optionally attempted, captured payment, paid, entitlement. */
async function order(label: string, buyer: string, promptLabel: string, status: (typeof ORDER_STATUSES)[number], amount = 49900, paidDaysAgo = 0, environment = "live") {
  const extras = orderExtras ? `, "fee_bps", "platform_fee_minor", "creator_earnings_minor"` : "";
  const extraValues = orderExtras ? `, 0, 0, ${amount}` : "";
  const id = (await pool.query(
    `INSERT INTO "purchase_order" ("id", "buyer_id", "prompt_id", "revision_id", "amount_minor", "currency", "provider", "provider_order_id", "environment", "updated_at"${extras})
     VALUES (uuidv7(), $1, $2, $3, $4, 'INR', 'test', $5, $6, now()${extraValues}) RETURNING "id"`,
    [buyer, P[promptLabel], REV[promptLabel], amount, `${tag}-ord-${label}`, environment],
  )).rows[0].id as string;
  O[label] = id;
  if (status === "created") return id;
  if (status === "attempted") { await pool.query(`UPDATE "purchase_order" SET "status" = 'attempted' WHERE "id" = $1`, [id]); return id; }
  if (status === "paid") {
    await pool.query(
      `INSERT INTO "payment" ("id", "order_id", ${paymentProvider ? `"provider", ` : ""}"provider_payment_id", "status", "amount_minor", "currency", "method", "captured_at", "updated_at")
       VALUES (uuidv7(), $1, ${paymentProvider ? `'test', ` : ""}$2, 'captured', $3, 'INR', 'upi', now(), now())`, [id, `${tag}-pay-${label}`, amount]);
    // paid_at is fixed once an order is paid, so an older payment date is set at the moment it becomes paid.
    await pool.query(`UPDATE "purchase_order" SET "status" = 'paid', "paid_at" = now() - ($2 || ' days')::interval WHERE "id" = $1`, [id, String(paidDaysAgo)]);
    E[label] = (await pool.query(
      `INSERT INTO "entitlement" ("id", "buyer_id", "prompt_id", "revision_id", "order_id", "updated_at") VALUES (uuidv7(), $1, $2, $3, $4, now()) RETURNING "id"`,
      [buyer, P[promptLabel], REV[promptLabel], id])).rows[0].id as string;
    return id;
  }
  await pool.query(`UPDATE "purchase_order" SET "status" = $2 WHERE "id" = $1`, [id, status]);
  return id;
}
const entVersion = async (label: string) => (await pool.query(`SELECT "updated_at" FROM "entitlement" WHERE "id" = $1`, [E[label]])).rows[0].updated_at as Date;
const activeAccess = async (buyer: string, promptLabel: string) =>
  (await pool.query(`SELECT count(*)::int AS n FROM "entitlement" WHERE "buyer_id" = $1 AND "prompt_id" = $2 AND "status" = 'active'`, [buyer, P[promptLabel]])).rows[0].n as number;
const revoke = (label: string, actor: string, reason: string, expected?: Date) =>
  entVersion(label).then((version) => orders.revokeEntitlement({ actorId: actor, entitlementId: E[label], reason, expected: expected ?? version }));

before(async () => {
  orderExtras = await hasColumn("purchase_order", "fee_bps");
  paymentProvider = await hasColumn("payment", "provider");
  for (const id of Object.values(U)) {
    await pool.query(`INSERT INTO "user" ("id", "name", "email", "email_verified", "role", "created_at", "updated_at") VALUES ($1, $1, $2, true, $3, now(), now())`, [id, `${id}@orders-test.invalid`, roleOf[id] ?? "user"]);
    await pool.query(`INSERT INTO "profile" ("user_id", "handle", "display_name", "updated_at") VALUES ($1, $2, $1, now())`, [id, handle(id)]);
  }
  await prompt("p1"); await prompt("p2"); await prompt("p3");
  // One buyer per status keeps the one-open-order rule out of the way; b1 has two prompts so the buyer filter has something to find.
  await order("paid1", U.b1, "p1", "paid", 49900);
  await order("paid2", U.b1, "p2", "paid", 19900);
  await order("created", U.b2, "p1", "created");
  await order("attempted", U.b3, "p1", "attempted");
  await order("failed", U.b4, "p1", "failed");
  await order("cancelled", U.b4, "p2", "cancelled");
  await order("expired", U.b2, "p2", "expired");
  await order("paid3", U.b3, "p3", "paid", 9900);
  // A paid order a month ago, for the date filter.
  await pool.query(`UPDATE "purchase_order" SET "created_at" = now() - interval '30 days' WHERE "id" = $1`, [O.paid3]);
  // A refund and webhook events: one mentions paid1 by its provider order id, one by a payment id, one is unrelated.
  const payment = (await pool.query(`SELECT "id" FROM "payment" WHERE "order_id" = $1`, [O.paid1])).rows[0].id;
  await pool.query(`INSERT INTO "refund" ("id", "payment_id", "provider_refund_id", "amount_minor", "status", "reason", "updated_at") VALUES (uuidv7(), $1, $2, 1000, 'processed', 'goodwill', now())`, [payment, `${tag}-rf-1`]);
  const hook = (suffix: string, type: string, payload: object) =>
    pool.query(`INSERT INTO "payment_webhook_event" ("id", "provider", "event_id", "event_type", "payload", "status") VALUES (uuidv7(), 'test', $1, $2, $3::jsonb, 'processed')`, [`${tag}-ev-${suffix}`, type, JSON.stringify(payload)]);
  await hook("a", "PAYMENT_SUCCESS", { data: { order: { order_id: `${tag}-ord-paid1` }, customer: { email: "secret-buyer@private.invalid" } } });
  await hook("b", "PAYMENT_REFUNDED", { data: { payment: { cf_payment_id: `${tag}-pay-paid1` } } });
  await hook("c", "PAYMENT_SUCCESS", { data: { order: { order_id: `${tag}-ord-paid2` } } });
});

after(async () => {
  const owned = (await pool.query(`SELECT "id" FROM "prompt" WHERE "owner_id" LIKE $1`, [`${tag}%`])).rows.map((row) => row.id);
  await pool.query(`DELETE FROM "audit_log" WHERE "target_id" = ANY($1)`, [Object.values(E)]).catch(() => {});
  await pool.query(`DELETE FROM "payment_webhook_event" WHERE "event_id" LIKE $1`, [`${tag}-ev-%`]).catch(() => {});
  await pool.query(`DELETE FROM "refund" WHERE "provider_refund_id" LIKE $1`, [`${tag}-rf-%`]).catch(() => {});
  await pool.query(`DELETE FROM "entitlement" WHERE "prompt_id" = ANY($1)`, [owned]).catch(() => {});
  await pool.query(`DELETE FROM "payment" WHERE "order_id" = ANY($1)`, [Object.values(O)]).catch(() => {});
  await pool.query(`DELETE FROM "purchase_order" WHERE "prompt_id" = ANY($1)`, [owned]).catch(() => {});
  await pool.query(`DELETE FROM "prompt" WHERE "id" = ANY($1)`, [owned]).catch(() => {});
  await pool.query(`DELETE FROM "user" WHERE "id" LIKE $1`, [`${tag}%`]).catch(() => {});
  await pool.end();
  await db.$disconnect();
});

const labelsOf = (rows: { providerOrderId: string | null }[]) => rows.map((r) => (r.providerOrderId ?? "").slice(tag.length + 5)).sort();
const mine = (buyerHandle: string) => filters({ buyer: buyerHandle });

describe("lists", () => {
  it("puts every order in exactly one status list, and the tabs add up to all", async () => {
    for (const user of [U.b1, U.b2, U.b3, U.b4]) {
      const base = mine(handle(user));
      const all = (await orders.listOrders(base)).rows;
      const seen: string[] = [];
      for (const status of ORDER_STATUSES) {
        const rows = (await orders.listOrders({ ...base, status })).rows;
        assert.ok(rows.every((r) => r.status === status));
        seen.push(...rows.map((r) => r.orderId));
      }
      assert.deepEqual([...seen].sort(), all.map((r) => r.orderId).sort());
      assert.equal(new Set(seen).size, seen.length);
      const counts = await orders.statusCounts(base);
      assert.equal(Object.values(counts).reduce((a, b) => a + b, 0), all.length);
      for (const status of ORDER_STATUSES) assert.equal(counts[status] ?? 0, all.filter((r) => r.status === status).length);
    }
  });
  it("shows each of the six statuses", async () => {
    const seen = new Set<string>();
    for (const user of [U.b1, U.b2, U.b3, U.b4]) for (const row of (await orders.listOrders(mine(handle(user)))).rows) seen.add(row.status);
    assert.deepEqual([...seen].sort(), [...ORDER_STATUSES].sort());
  });
  it("filters by buyer handle or id, prompt, provider order id and date", async () => {
    assert.deepEqual(labelsOf((await orders.listOrders(filters({ buyer: handle(U.b1) }))).rows), ["paid1", "paid2"]);
    assert.deepEqual(labelsOf((await orders.listOrders(filters({ buyer: U.b1 }))).rows), ["paid1", "paid2"]);
    assert.deepEqual(labelsOf((await orders.listOrders(filters({ buyer: handle(U.b1).toUpperCase() }))).rows), ["paid1", "paid2"]);
    assert.deepEqual(labelsOf((await orders.listOrders(filters({ prompt: `${tag}-p1` }))).rows), ["attempted", "created", "failed", "paid1"]);
    assert.deepEqual(labelsOf((await orders.listOrders(filters({ ref: `${tag}-ord-expired` }))).rows), ["expired"]);
    assert.deepEqual(labelsOf((await orders.listOrders(filters({ prompt: `${tag}-p3`, status: "paid" }))).rows), ["paid3"]);
    const day = (offsetDays: number) => new Date(Date.now() - offsetDays * 86_400_000).toISOString().slice(0, 10);
    assert.deepEqual(labelsOf((await orders.listOrders(filters({ prompt: `${tag}-p3`, from: day(35), to: day(25) }))).rows), ["paid3"]);
    assert.deepEqual(labelsOf((await orders.listOrders(filters({ prompt: `${tag}-p3`, from: day(7) }))).rows), []);
    assert.deepEqual(labelsOf((await orders.listOrders(filters({ prompt: `${tag}-p3`, to: day(31) }))).rows), []);
  });
  it("keeps the amount in minor units with its currency", async () => {
    const row = (await orders.listOrders(filters({ ref: `${tag}-ord-paid2` }))).rows[0];
    assert.deepEqual({ amount: row.amountMinor, currency: row.currency, entitlement: row.entitlementStatus }, { amount: 19900, currency: "INR", entitlement: "active" });
  });
  it("pages without losing or repeating rows", async () => {
    const first = await orders.listOrders({ ...filters({ prompt: `${tag}-p1` }), offset: 0 });
    assert.equal(first.more, false);
    assert.equal(first.rows.length, 4);
    assert.ok(first.rows.every((r, i, all) => i === 0 || all[i - 1].createdAt >= r.createdAt));
  });
  it("says whether any live order exists", async () => {
    assert.equal(await orders.anyLiveOrders(), true);
  });
});

describe("the payment window", () => {
  it("the paid-since list agrees with the overview tile on the same paid_at boundary", async () => {
    // paid3 was created 30 days ago but paid just now; another order is created now but was paid 40 days ago.
    await order("oldpaid", U.b3, "p2", "paid", 7700, 40);
    const since = new Date(Date.now() - 29 * 86_400_000);
    const sinceDay = since.toISOString().slice(0, 10);
    const start = new Date(`${sinceDay}T00:00:00.000Z`);
    const tiles = await orders.orderTiles(start);
    const everything: Awaited<ReturnType<typeof orders.listOrders>>["rows"] = [];
    for (let offset = 0, guard = 0; guard < 400; guard += 1) {
      const page = await orders.listOrders({ ...filters({ status: "paid", env: "live", paidFrom: sinceDay }), offset });
      everything.push(...page.rows);
      if (!page.more) break;
      offset += page.rows.length;
    }
    assert.equal(everything.length, tiles.paid30);
    assert.ok(everything.every((r) => r.paidAt && r.paidAt >= start));
    assert.ok(!everything.some((r) => r.orderId === O.oldpaid));
    assert.ok(everything.some((r) => r.orderId === O.paid3), "an old order paid recently is in both");
    const lastDay = Object.fromEntries(tiles.revenue30.map((r) => [r.currency, r.amountMinor]));
    assert.equal(everything.reduce((sum, r) => sum + r.amountMinor, 0), lastDay.INR ?? 0);
    // Without the window the old payment is back.
    assert.ok((await orders.listOrders(filters({ ref: `${tag}-ord-oldpaid`, status: "paid" }))).rows.length === 1);
    assert.equal((await orders.listOrders(filters({ ref: `${tag}-ord-oldpaid`, status: "paid", paidFrom: sinceDay }))).rows.length, 0);
  });
  it("tabs and counts follow the window too", async () => {
    const sinceDay = new Date(Date.now() - 29 * 86_400_000).toISOString().slice(0, 10);
    const counts = await orders.statusCounts(filters({ prompt: `${tag}-p2`, paidFrom: sinceDay }));
    assert.deepEqual(Object.keys(counts).filter((s) => s !== "paid"), []);
  });
  it("year zero is dropped and the edge days work, so a bad link never throws", async () => {
    const f = filters({ from: "0000-01-01", to: "0000-12-31", paidFrom: "0000-01-01", ref: `${tag}-ord-expired` });
    assert.deepEqual([f.from, f.to, f.paidFrom], [null, null, null]);
    assert.equal((await orders.listOrders(f)).rows.length, 1);
    const wide = filters({ from: "0001-01-01", to: "9999-12-31", ref: `${tag}-ord-expired` });
    assert.equal((await orders.listOrders(wide)).rows.length, 1);
    assert.deepEqual(Object.values(await orders.statusCounts(wide)), [1]);
  });
});

describe("the order page", () => {
  it("shows the order, its payments, refunds and the webhook events that mention it", async () => {
    const order = await orders.getOrder(O.paid1);
    assert.ok(order);
    assert.deepEqual({ status: order.status, amount: order.amountMinor, version: order.revisionVersion, title: order.promptTitle, payments: order.paymentCount, entitlement: order.entitlementStatus },
      { status: "paid", amount: 49900, version: 1, title: "Title p1", payments: 1, entitlement: "active" });
    assert.ok(order.entitlementUpdatedAt instanceof Date);
    const parts = await orders.orderParts(O.paid1);
    assert.equal(parts.payments.length, 1);
    assert.deepEqual({ status: parts.payments[0].status, refunded: parts.payments[0].refundedMinor, method: parts.payments[0].method }, { status: "captured", refunded: 1000, method: "upi" });
    assert.deepEqual(parts.refunds.map((r) => [r.amountMinor, r.status]), [[1000, "processed"]]);
    assert.deepEqual(parts.webhooks.map((w) => w.eventType).sort(), ["PAYMENT_REFUNDED", "PAYMENT_SUCCESS"]);
  });
  it("never exposes an event's contents, and leaves out events about other orders", async () => {
    const parts = await orders.orderParts(O.paid1);
    assert.ok(!JSON.stringify(parts.webhooks).includes("secret-buyer"));
    assert.deepEqual(Object.keys(parts.webhooks[0]).sort(), ["error", "eventRowId", "eventType", "processedAt", "provider", "receivedAt", "status"]);
    assert.deepEqual((await orders.orderParts(O.paid2)).webhooks.map((w) => w.eventType), ["PAYMENT_SUCCESS"]);
    assert.deepEqual((await orders.orderParts(O.created)).webhooks, []);
  });
  it("is empty for an order with no payment, and is null for an unknown order", async () => {
    const parts = await orders.orderParts(O.created);
    assert.deepEqual([parts.payments.length, parts.refunds.length], [0, 0]);
    assert.equal(await orders.getOrder("00000000-0000-7000-8000-000000000000"), null);
  });
});

describe("sales and tiles", () => {
  it("counts a prompt's orders, paid orders, access and money per currency", async () => {
    const sales = await orders.promptSales(P.p1);
    assert.deepEqual({ orders: sales.orders, paid: sales.paid, active: sales.activeAccess, revoked: sales.revokedAccess, revenue: sales.revenue }, { orders: 4, paid: 1, active: 1, revoked: 0, revenue: [{ currency: "INR", amountMinor: 49900 }] });
  });
  it("overview tiles equal direct counts over the same view", async () => {
    const tiles = await orders.orderTiles(new Date(Date.now() - 29 * 86_400_000));
    const direct = (await pool.query(`SELECT count(*)::int AS n, (count(*) FILTER (WHERE "status" = 'paid'))::int AS paid, coalesce(sum("amount_minor") FILTER (WHERE "status" = 'paid'), 0)::bigint AS revenue FROM "purchase_order" WHERE "environment" = 'live'`)).rows[0];
    assert.equal(tiles.total, direct.n);
    assert.equal(tiles.byStatus.paid ?? 0, direct.paid);
    assert.equal(tiles.revenueAll.reduce((sum, r) => sum + r.amountMinor, 0), Number(direct.revenue));
    assert.equal(Object.values(tiles.byStatus).reduce((a, b) => a + b, 0), tiles.total);
  });
});

describe("sandbox orders", () => {
  it("are labelled in the lists and left out of every money total and paid count", async () => {
    const since = new Date(Date.now() - 29 * 86_400_000);
    const paidOrders = async () => (await pool.query(`SELECT "orders_paid" FROM "admin_user_overview" WHERE "user_id" = $1`, [U.b4])).rows[0].orders_paid as number;
    const before = { tiles: await orders.orderTiles(since), sales: await orders.promptSales(P.p3), paid: await paidOrders() };
    await order("sandbox", U.b4, "p3", "paid", 60000, 0, "sandbox");
    const tiles = await orders.orderTiles(since);
    assert.deepEqual({ ...tiles, tests: 0 }, { ...before.tiles, tests: 0 });
    assert.equal(tiles.tests, before.tiles.tests + 1);
    assert.deepEqual(await orders.promptSales(P.p3), { ...before.sales, tests: before.sales.tests + 1 });
    assert.equal(await paidOrders(), before.paid);

    const ref = `${tag}-ord-sandbox`;
    assert.equal((await orders.listOrders(filters({ ref }))).rows[0].test, true);
    assert.equal((await orders.getOrder(O.sandbox))?.test, true);
    assert.equal((await orders.listOrders(filters({ ref, env: "sandbox" }))).rows.length, 1);
    assert.equal((await orders.listOrders(filters({ ref, env: "live" }))).rows.length, 0);
  });
  it("cannot be turned into live ones later", async () => {
    await assert.rejects(pool.query(`UPDATE "purchase_order" SET "environment" = 'live' WHERE "id" = $1`, [O.sandbox]), /prompy_environment_fixed/);
    await assert.rejects(pool.query(`UPDATE "purchase_order" SET "environment" = 'sandbox' WHERE "id" = $1`, [O.paid1]), /prompy_environment_fixed/);
  });
});

describe("revoking access", () => {
  it("is refused to anyone who is not an admin", async () => {
    assert.match(await refusal(revoke("paid2", U.reviewer, "staff")), /prompy_admin_not_admin/);
    assert.match(await refusal(revoke("paid2", U.b2, "staff")), /prompy_admin_not_admin/);
    assert.equal(await activeAccess(U.b1, "p2"), 1);
  });
  it("refuses an unknown reason, an unknown entitlement and the admin's own purchase", async () => {
    assert.equal(await refusal(revoke("paid2", U.admin, "refund")), "entitlement_reason");
    assert.equal(await refusal(revoke("paid2", U.admin, "")), "entitlement_reason");
    assert.equal(await refusal(orders.revokeEntitlement({ actorId: U.admin, entitlementId: "00000000-0000-7000-8000-000000000000", reason: "staff", expected: new Date() })), "entitlement_not_found");
    // The admin's own purchase.
    await prompt("p4");
    await order("mine", U.admin2, "p4", "paid");
    assert.equal(await refusal(revoke("mine", U.admin2, "staff")), "entitlement_self");
    assert.equal(await activeAccess(U.admin2, "p4"), 1);
    // Another admin may handle it.
    await revoke("mine", U.admin, "fraud");
    assert.equal(await activeAccess(U.admin2, "p4"), 0);
  });
  it("refuses a page opened before the access changed, and changes nothing", async () => {
    const stale = new Date((await entVersion("paid2")).getTime() - 5000);
    assert.equal(await refusal(revoke("paid2", U.admin, "staff", stale)), "entitlement_stale");
    assert.equal(await activeAccess(U.b1, "p2"), 1);
    assert.equal((await pool.query(`SELECT count(*)::int AS n FROM "audit_log" WHERE "action" = 'entitlement.revoke' AND "target_id" = $1`, [E.paid2])).rows[0].n, 0);
  });
  it("revokes, keeps the order paid, locks the prompt again and audits it without personal data", async () => {
    const orderId = await revoke("paid2", U.admin, "chargeback");
    assert.equal(orderId, O.paid2);
    assert.equal(await activeAccess(U.b1, "p2"), 0);
    const row = (await pool.query(`SELECT "status", "revoke_reason", "revoked_at" FROM "entitlement" WHERE "id" = $1`, [E.paid2])).rows[0];
    assert.deepEqual({ status: row.status, reason: row.revoke_reason, revokedAt: row.revoked_at instanceof Date }, { status: "revoked", reason: "chargeback", revokedAt: true });
    const order = await orders.getOrder(O.paid2);
    assert.deepEqual({ status: order?.status, entitlement: order?.entitlementStatus, reason: order?.revokeReason }, { status: "paid", entitlement: "revoked", reason: "chargeback" });
    const audit = (await pool.query(`SELECT "actor_id", "target_type", "data" FROM "audit_log" WHERE "action" = 'entitlement.revoke' AND "target_id" = $1`, [E.paid2])).rows;
    assert.equal(audit.length, 1);
    assert.deepEqual({ actor: audit[0].actor_id, type: audit[0].target_type, reason: audit[0].data.reason, order: audit[0].data.orderId }, { actor: U.admin, type: "entitlement", reason: "chargeback", order: O.paid2 });
    assert.ok(!JSON.stringify(audit[0].data).includes("@"));
  });
  it("cannot revoke again, and cannot be undone", async () => {
    assert.equal(await refusal(orders.revokeEntitlement({ actorId: U.admin, entitlementId: E.paid2, reason: "fraud", expected: await entVersion("paid2") })), "entitlement_stale");
    await assert.rejects(pool.query(`UPDATE "entitlement" SET "status" = 'active', "revoked_at" = NULL, "revoke_reason" = NULL WHERE "id" = $1`, [E.paid2]), /revoked stays revoked|bad_move/);
  });
  it("lets only one of two simultaneous revokes through", async () => {
    const version = await entVersion("paid1");
    const results = await Promise.all([
      refusal(orders.revokeEntitlement({ actorId: U.admin, entitlementId: E.paid1, reason: "staff", expected: version })),
      refusal(orders.revokeEntitlement({ actorId: U.admin, entitlementId: E.paid1, reason: "staff", expected: version })),
    ]);
    assert.deepEqual([...results].sort(), ["", "entitlement_stale"]);
    assert.equal((await pool.query(`SELECT count(*)::int AS n FROM "audit_log" WHERE "action" = 'entitlement.revoke' AND "target_id" = $1`, [E.paid1])).rows[0].n, 1);
  });
  it("shows revoked access in the lists and the sales", async () => {
    const sales = await orders.promptSales(P.p1);
    assert.deepEqual({ active: sales.activeAccess, revoked: sales.revokedAccess, paid: sales.paid }, { active: 0, revoked: 1, paid: 1 });
  });
  it("needs a new order to buy again after a revocation", async () => {
    const again = await order("again", U.b1, "p1", "paid");
    assert.ok(again);
    assert.equal(await activeAccess(U.b1, "p1"), 1);
  });
});

it("links a lost dispute to its order by our own order id", async () => {
  const webhooks = await import("@/lib/server/webhooks");
  await pool.query(`INSERT INTO "payment_webhook_event" ("id", "provider", "event_id", "event_type", "payload", "status") VALUES (uuidv7(), 'test', $1, $2, $3::jsonb, 'processed')`,
    [`${tag}-ev-dispute`, `${tag}-DISPUTE`, JSON.stringify({ orderId: O.paid1, disputeId: `${tag}-d1` })]);
  const { rows } = await webhooks.listWebhooks("processed", null);
  assert.equal(rows.find((row) => row.eventType === `${tag}-DISPUTE`)?.orderId, O.paid1);
});
