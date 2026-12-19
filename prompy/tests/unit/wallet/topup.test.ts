import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isTopUpAmount, parseRupees } from "@/lib/wallet/topup";

describe("top-up amounts", () => {
  it("turns typed rupees into exact paise", () => {
    assert.equal(parseRupees("500"), 50_000);
    assert.equal(parseRupees(" 499.5 "), 49_950);
    assert.equal(parseRupees("1234.07"), 123_407);
    for (const bad of ["", "-5", "1e3", "10.999", "₹10", "1,000", "12345678"]) assert.equal(parseRupees(bad), null, bad);
  });

  it("accepts only whole paise inside the limits", () => {
    assert.equal(isTopUpAmount(1_000), true);
    assert.equal(isTopUpAmount(5_000_000), true);
    for (const bad of [999, 5_000_001, 1000.5, "1000", null]) assert.equal(isTopUpAmount(bad), false, String(bad));
  });
});
