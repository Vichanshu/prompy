import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { planPurchase } from "@/lib/wallet/rules";

const plan = (spendMinor: number, earningsMinor: number, price: number) => planPurchase({ spendMinor, earningsMinor }, price);

describe("paying for a purchase", () => {
  it("uses added money first, then earnings", () => {
    assert.deepEqual(plan(500, 500, 400), { fromSpend: 400, fromEarnings: 0 });
    assert.deepEqual(plan(300, 500, 400), { fromSpend: 300, fromEarnings: 100 });
    assert.deepEqual(plan(0, 400, 400), { fromSpend: 0, fromEarnings: 400 });
  });

  it("refuses when the balance is short, counting a chargeback debt", () => {
    assert.equal(plan(100, 200, 400), null);
    assert.equal(plan(-300, 500, 400), null);
    assert.deepEqual(plan(-300, 700, 400), { fromSpend: 0, fromEarnings: 400 });
    assert.equal(plan(500, 0, 0), null);
  });
});
