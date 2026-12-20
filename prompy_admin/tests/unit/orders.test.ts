import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  canRevoke, entitlementLabel, isOrderId, ORDER_ERRORS, ORDER_NOTICES, ORDER_STATUSES, ORDER_STATUS_LABEL, orderErrorKey, orderQuery, orderStatusLabel,
  parseOrderFilters, revokeReasonLabel, revokeSchema, REVOKE_REASONS, sumByCurrency,
} from "@/lib/orders/rules";
import { STAFF_ERRORS } from "@/lib/server/auth/staff-admin";
import { can } from "@/lib/auth/permissions";
import { navFor } from "@/lib/nav";

const ID = "0192b0a0-0000-7000-8000-000000000001";

describe("statuses", () => {
  it("has the six order statuses, each with a label", () => {
    assert.deepEqual([...ORDER_STATUSES], ["created", "attempted", "paid", "failed", "cancelled", "expired"]);
    for (const status of ORDER_STATUSES) assert.ok(ORDER_STATUS_LABEL[status].length > 0);
  });
  it("shows an unknown stored status as it is, never hidden", () => {
    assert.equal(orderStatusLabel("paid"), "Paid");
    assert.equal(orderStatusLabel("mystery"), "mystery");
    assert.equal(orderStatusLabel("constructor"), "constructor");
  });
  it("names access and revoke reasons", () => {
    assert.equal(entitlementLabel("active"), "Active");
    assert.equal(entitlementLabel("revoked"), "Revoked");
    assert.equal(entitlementLabel(null), "None");
    assert.equal(revokeReasonLabel("chargeback"), "Chargeback");
    assert.equal(revokeReasonLabel(null), "-");
    assert.equal(revokeReasonLabel("other"), "other");
  });
});

describe("filters", () => {
  it("defaults to every status, no filter and the first page", () => {
    assert.deepEqual(parseOrderFilters({}), { env: null, status: null, from: null, to: null, paidFrom: null, buyer: "", prompt: "", ref: "", offset: 0 });
  });
  it("keeps good values and drops bad ones without an error", () => {
    const f = parseOrderFilters({ env: "live", status: "paid", from: "2026-12-01", to: "2026-12-31", paidFrom: "2026-11-20", buyer: " alice ", prompt: "my-prompt", ref: "order_123", offset: "100" });
    assert.deepEqual(f, { env: "live", status: "paid", from: "2026-12-01", to: "2026-12-31", paidFrom: "2026-11-20", buyer: "alice", prompt: "my-prompt", ref: "order_123", offset: 100 });
    const bad = parseOrderFilters({ env: "production", status: "refunded", from: "2026-02-31", to: "yesterday", buyer: "a b; DROP", prompt: "x".repeat(200), ref: "<script>", offset: "-5" });
    assert.deepEqual(bad, { env: null, status: null, from: null, to: null, paidFrom: null, buyer: "", prompt: "", ref: "", offset: 0 });
    assert.equal(parseOrderFilters({ status: ["paid", "failed"] }).status, "paid");
    assert.equal(parseOrderFilters({ offset: "1.5" }).offset, 0);
  });
  it("drops year zero, which PostgreSQL cannot cast, in every date filter", () => {
    const f = parseOrderFilters({ from: "0000-01-01", to: "0000-12-31", paidFrom: "0000-06-15" });
    assert.deepEqual([f.from, f.to, f.paidFrom], [null, null, null]);
    const edge = parseOrderFilters({ from: "0001-01-01", to: "9999-12-31", paidFrom: "0001-02-03" });
    assert.deepEqual([edge.from, edge.to, edge.paidFrom], ["0001-01-01", "9999-12-31", "0001-02-03"]);
  });
  it("carries the payment window into the query string and back", () => {
    const f = parseOrderFilters({ status: "paid", paidFrom: "2026-11-20" });
    assert.equal(orderQuery(f), "?status=paid&paidFrom=2026-11-20");
    assert.deepEqual(parseOrderFilters(Object.fromEntries(new URLSearchParams(orderQuery(f)))), f);
    assert.equal(orderQuery(f, { paidFrom: null }), "?status=paid");
  });
  it("builds a query string that round-trips and leaves defaults out", () => {
    assert.equal(orderQuery(parseOrderFilters({})), "");
    const f = parseOrderFilters({ status: "failed", buyer: "alice", offset: "50" });
    assert.equal(orderQuery(f), "?status=failed&buyer=alice&offset=50");
    assert.deepEqual(parseOrderFilters(Object.fromEntries(new URLSearchParams(orderQuery(f)))), f);
    assert.equal(orderQuery(f, { status: null, offset: 0 }), "?buyer=alice");
  });
});

describe("ids and money", () => {
  it("accepts only an order id shaped like a uuid", () => {
    assert.equal(isOrderId(ID), true);
    assert.equal(isOrderId("../etc/passwd"), false);
    assert.equal(isOrderId(`${ID} `), false);
  });
  it("adds money per currency, never across currencies", () => {
    assert.deepEqual(sumByCurrency([{ currency: "INR", amountMinor: 100 }, { currency: "USD", amountMinor: 5 }, { currency: "INR", amountMinor: 250 }]),
      [{ currency: "INR", amountMinor: 350 }, { currency: "USD", amountMinor: 5 }]);
    assert.deepEqual(sumByCurrency([]), []);
  });
});

describe("revoking", () => {
  const good = { target: ID, order: ID, reason: "chargeback", expected: "2026-12-17T10:00:00.000Z", confirm: "yes" };
  it("accepts chargeback, fraud and staff only", () => {
    for (const reason of REVOKE_REASONS) assert.equal(revokeSchema.safeParse({ ...good, reason }).success, true);
    for (const reason of ["refund", "", "Chargeback", "other"]) assert.equal(revokeSchema.safeParse({ ...good, reason }).success, false);
  });
  it("needs the confirmation, the page's version and no extra fields", () => {
    assert.equal(revokeSchema.safeParse({ ...good, confirm: "no" }).success, false);
    const { confirm: _c, ...noConfirm } = good;
    assert.equal(revokeSchema.safeParse(noConfirm).success, false);
    assert.equal(revokeSchema.safeParse({ ...good, expected: "yesterday" }).success, false);
    assert.equal(revokeSchema.safeParse({ ...good, actor: "someone" }).success, false);
    assert.equal(revokeSchema.safeParse({ ...good, target: "nope" }).success, false);
  });
  it("offers revoke only for active access that is not the admin's own", () => {
    assert.equal(canRevoke({ status: "active", buyerId: "buyer" }, "admin"), true);
    assert.equal(canRevoke({ status: "active", buyerId: "admin" }, "admin"), false);
    assert.equal(canRevoke({ status: "revoked", buyerId: "buyer" }, "admin"), false);
    assert.equal(canRevoke({ status: null, buyerId: "buyer" }, "admin"), false);
    assert.equal(canRevoke({ status: "active", buyerId: null }, "admin"), true);
  });
  it("is an admin-only, step-up action, and there is no way to grant", () => {
    assert.equal(can("admin", "commerce.revoke"), true);
    assert.equal(can("reviewer", "commerce.revoke"), false);
    assert.equal(can("reviewer", "commerce.view"), false);
    assert.equal(can("admin", "commerce.view"), true);
  });
});

describe("errors and notices", () => {
  it("maps each database code to a fixed key that the pages can show", () => {
    assert.equal(orderErrorKey(new Error("ERROR: prompy_entitlement_stale")), "entitlement_stale");
    assert.equal(orderErrorKey(new Error("prompy_entitlement_self")), "entitlement_self");
    assert.equal(orderErrorKey(new Error("prompy_entitlement_reason")), "entitlement_reason");
    assert.equal(orderErrorKey(new Error("prompy_entitlement_not_found")), "entitlement_not_found");
    assert.equal(orderErrorKey(new Error("something else")), null);
    for (const key of Object.keys(ORDER_ERRORS)) assert.ok(Object.hasOwn(STAFF_ERRORS, key), `${key} is shown by the pages`);
    assert.ok(ORDER_NOTICES.revoked.length > 0);
  });
});

describe("the sidebar", () => {
  it("lists Orders for admins only", () => {
    assert.ok(navFor("admin").some((item) => item.href === "/orders"));
    assert.ok(!navFor("reviewer").some((item) => item.href === "/orders"));
  });
});
