import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isValidEntry, leavesEnough, MAX_ENTRY_MINOR, type EntryInput } from "@/lib/wallet/rules";

const entry = (over: Partial<EntryInput> = {}): EntryInput => ({
  bucket: "spend", kind: "topup", amountMinor: 100, reference: "r", idempotencyKey: "k", ...over,
});

describe("wallet entry shape", () => {
  it("accepts each kind in its own balance and direction", () => {
    assert.ok(isValidEntry(entry()));
    assert.ok(isValidEntry(entry({ kind: "purchase", amountMinor: -100 })));
    assert.ok(isValidEntry(entry({ kind: "purchase", bucket: "earnings", amountMinor: -100 })));
    assert.ok(isValidEntry(entry({ kind: "sale", bucket: "earnings" })));
    assert.ok(isValidEntry(entry({ kind: "withdrawal_hold", bucket: "earnings", amountMinor: -100 })));
    assert.ok(isValidEntry(entry({ kind: "adjustment", amountMinor: -1 })));
  });

  it("never lets a top-up become withdrawable or money appear from a debit kind", () => {
    assert.equal(isValidEntry(entry({ bucket: "earnings" })), false);
    assert.equal(isValidEntry(entry({ kind: "withdrawal_hold", bucket: "spend", amountMinor: -100 })), false);
    assert.equal(isValidEntry(entry({ kind: "purchase", amountMinor: 100 })), false);
    assert.equal(isValidEntry(entry({ kind: "topup", amountMinor: -100 })), false);
    assert.equal(isValidEntry(entry({ kind: "sale", bucket: "spend" })), false);
  });

  it("refuses bad amounts and keys", () => {
    for (const amountMinor of [0, 1.5, NaN, Infinity, MAX_ENTRY_MINOR + 1]) assert.equal(isValidEntry(entry({ amountMinor })), false);
    assert.equal(isValidEntry(entry({ idempotencyKey: "" })), false);
    assert.equal(isValidEntry(entry({ reference: "x".repeat(201) })), false);
    assert.equal(isValidEntry(entry({ kind: "__proto__" as never })), false);
  });

  it("only lets a chargeback go below zero", () => {
    assert.equal(leavesEnough(100, { kind: "purchase", amountMinor: -100 }), true);
    assert.equal(leavesEnough(100, { kind: "purchase", amountMinor: -101 }), false);
    assert.equal(leavesEnough(0, { kind: "chargeback", amountMinor: -101 }), true);
    assert.equal(leavesEnough(-50, { kind: "topup", amountMinor: 10 }), true);
  });
});
