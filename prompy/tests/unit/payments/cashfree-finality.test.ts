import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { expiredOrderState } from "@/lib/payments/providers/cashfree/finality";

const p = (payment_status: string, extra: object = {}) => ({ payment_status, ...extra });

describe("expired Cashfree order", () => {
  it("is closed only when every attempt ended without money", () => {
    assert.equal(expiredOrderState([]), "closed");
    assert.equal(expiredOrderState([p("FAILED"), p("USER_DROPPED"), p("CANCELLED"), p("VOID"), p("NOT_ATTEMPTED")]), "closed");
  });

  it("is paid when any attempt succeeded", () => {
    assert.equal(expiredOrderState([p("PENDING"), p("SUCCESS", { is_captured: true })]), "paid");
    assert.equal(expiredOrderState([p("SUCCESS")]), "paid");
  });

  it("is unknown while an attempt can still succeed or cannot be read", () => {
    for (const payments of [[p("PENDING")], [p("FAILED"), p("PENDING")], [p("SUCCESS", { is_captured: false })], [p("SOMETHING")], [null], "nope"]) {
      assert.equal(expiredOrderState(payments), "unknown", JSON.stringify(payments));
    }
  });
});
