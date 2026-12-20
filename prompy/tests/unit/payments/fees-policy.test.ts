import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readPaymentsConfig } from "@/lib/payments/config";
import { isValidFeeBps, splitFee } from "@/lib/payments/fees";
import { isAllowedIp, parseIpAllowlist } from "@/lib/payments/ip-allowlist";
import { checkPrice, paymentPolicy } from "@/lib/payments/policy";

describe("splitFee", () => {
  it("splits in whole minor units and always adds up", () => {
    assert.deepEqual(splitFee(49900, 2000), { feeBps: 2000, platformFeeMinor: 9980, creatorEarningsMinor: 39920 });
    assert.deepEqual(splitFee(100, 0), { feeBps: 0, platformFeeMinor: 0, creatorEarningsMinor: 100 });
    assert.deepEqual(splitFee(100, 5000), { feeBps: 5000, platformFeeMinor: 50, creatorEarningsMinor: 50 });
  });

  it("rounds the fee down so the creator never loses a paisa to rounding", () => {
    const split = splitFee(333, 1000); // 33.3 paise
    assert.equal(split.platformFeeMinor, 33);
    assert.equal(split.platformFeeMinor + split.creatorEarningsMinor, 333);
  });

  it("adds up for many amounts and rates", () => {
    for (const amount of [1, 7, 99, 100, 101, 12345, 999_999, paymentPolicy.maxPriceMinor]) {
      for (const bps of [0, 1, 250, 1000, 2000, 3333, 5000]) {
        const split = splitFee(amount, bps);
        assert.equal(split.platformFeeMinor + split.creatorEarningsMinor, amount);
        assert.ok(split.platformFeeMinor >= 0 && split.creatorEarningsMinor >= 0);
      }
    }
  });

  it("refuses bad amounts and rates", () => {
    for (const amount of [0, -1, 1.5, NaN, Infinity]) assert.throws(() => splitFee(amount, 1000), RangeError);
    for (const bps of [-1, 5001, 1.5, NaN]) assert.throws(() => splitFee(100, bps), RangeError);
    assert.equal(isValidFeeBps("2000"), false);
  });
});

describe("checkPrice", () => {
  it("accepts a normal INR price", () => assert.deepEqual(checkPrice(49900, "INR"), { ok: true }));

  it("refuses prices outside policy, bad types and other currencies", () => {
    assert.deepEqual(checkPrice(paymentPolicy.minPriceMinor - 1, "INR"), { ok: false, reason: "too_low" });
    assert.deepEqual(checkPrice(paymentPolicy.maxPriceMinor + 1, "INR"), { ok: false, reason: "too_high" });
    assert.deepEqual(checkPrice(100, "USD"), { ok: false, reason: "currency" });
    assert.deepEqual(checkPrice(100, "__proto__"), { ok: false, reason: "currency" });
    assert.deepEqual(checkPrice(100, null), { ok: false, reason: "currency" });
    for (const bad of ["499", 1.5, -5, 0, NaN, null, undefined, {}]) {
      assert.deepEqual(checkPrice(bad, "INR"), { ok: false, reason: "invalid" });
    }
  });
});

describe("readPaymentsConfig", () => {
  it("is off without a provider", () => assert.deepEqual(readPaymentsConfig({}), { ok: false, problem: "off" }));

  it("uses the default fee and normalises the provider name", () => {
    assert.deepEqual(readPaymentsConfig({ PAYMENT_PROVIDER: " Cashfree " }), { ok: true, providerId: "cashfree", feeBps: 2000 });
  });

  it("reads a valid fee, including zero", () => {
    assert.deepEqual(readPaymentsConfig({ PAYMENT_PROVIDER: "cashfree", PLATFORM_FEE_BPS: "0" }), { ok: true, providerId: "cashfree", feeBps: 0 });
    assert.deepEqual(readPaymentsConfig({ PAYMENT_PROVIDER: "cashfree", PLATFORM_FEE_BPS: "1500" }), { ok: true, providerId: "cashfree", feeBps: 1500 });
  });

  it("turns payments off for a mistyped fee instead of charging with a wrong split", () => {
    for (const fee of ["20%", "-1", "5001", "1e3", "abc", "10.5", "999999"]) {
      assert.deepEqual(readPaymentsConfig({ PAYMENT_PROVIDER: "cashfree", PLATFORM_FEE_BPS: fee }), { ok: false, problem: "bad_fee" }, fee);
    }
  });
});

describe("webhook IP allowlist", () => {
  it("is off when unset or empty", () => {
    assert.equal(parseIpAllowlist(undefined), null);
    assert.equal(parseIpAllowlist(" , "), null);
  });

  it("allows only listed addresses", () => {
    const list = parseIpAllowlist("52.66.101.190, 3.109.102.144")!;
    assert.equal(isAllowedIp(list, "52.66.101.190"), true);
    assert.equal(isAllowedIp(list, "3.109.102.144"), true);
    assert.equal(isAllowedIp(list, "1.2.3.4"), false);
    assert.equal(isAllowedIp(list, null), false);
  });
});
