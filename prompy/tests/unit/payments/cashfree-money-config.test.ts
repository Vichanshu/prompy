import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createCashfreeProvider } from "@/lib/payments/providers/cashfree";
import { storedEnvironment } from "@/lib/payments/registry";
import { readCashfreeConfig } from "@/lib/payments/providers/cashfree/config";
import { minorToRupees, rupeesToMinor } from "@/lib/payments/providers/cashfree/money";

describe("Cashfree money", () => {
  it("converts clean rupee amounts to paise", () => {
    assert.equal(rupeesToMinor(499), 49900);
    assert.equal(rupeesToMinor(170.0), 17000);
    assert.equal(rupeesToMinor(19.99), 1999);
    assert.equal(rupeesToMinor(0.01), 1);
    assert.equal(rupeesToMinor(1.1), 110);
  });

  it("refuses anything that is not exactly a whole number of paise", () => {
    for (const bad of [170.005, 0.1 + 0.2, 0.001, 1e-9, 1.234]) assert.equal(rupeesToMinor(bad), null, String(bad));
  });

  it("refuses zero, negatives, non-numbers and huge values", () => {
    for (const bad of [0, -5, NaN, Infinity, "499", "499.00", null, undefined, {}, [], 1e15]) {
      assert.equal(rupeesToMinor(bad), null, String(bad));
    }
  });

  it("round-trips every paise amount up to a lakh rupees in steps", () => {
    for (let minor = 1; minor <= 1_000_000; minor += 997) assert.equal(rupeesToMinor(minorToRupees(minor)), minor);
  });

  it("refuses to send an invalid amount", () => {
    for (const bad of [0, -1, 1.5, NaN, 1e13]) assert.throws(() => minorToRupees(bad), RangeError);
  });
});

describe("Cashfree config", () => {
  const keys = { CASHFREE_CLIENT_ID: "id", CASHFREE_CLIENT_SECRET: "secret" };

  it("names the missing variables, never their values", () => {
    assert.deepEqual(readCashfreeConfig({}), { ok: false, problem: "missing", names: ["CASHFREE_CLIENT_ID", "CASHFREE_CLIENT_SECRET"] });
    assert.deepEqual(readCashfreeConfig({ CASHFREE_CLIENT_ID: "id" }), { ok: false, problem: "missing", names: ["CASHFREE_CLIENT_SECRET"] });
  });

  it("defaults to sandbox", () => {
    const result = readCashfreeConfig({ ...keys });
    assert.ok(result.ok && result.config.environment === "sandbox");
  });

  it("stores orders as live only with production keys", () => {
    const stored = (environment: "sandbox" | "production") =>
      storedEnvironment(createCashfreeProvider({ clientId: "id", clientSecret: "secret", environment }));
    assert.equal(stored("production"), "live");
    assert.equal(stored("sandbox"), "sandbox");
  });

  it("refuses an unknown environment", () => {
    assert.deepEqual(readCashfreeConfig({ ...keys, CASHFREE_ENV: "live" }), { ok: false, problem: "bad_environment", names: ["CASHFREE_ENV"] });
  });

  it("accepts production keys only on a production deployment", () => {
    const production = { ...keys, CASHFREE_ENV: "production" };
    assert.equal(readCashfreeConfig({ ...production, VERCEL_ENV: "production" }).ok, true);
    assert.equal(readCashfreeConfig({ ...production, NODE_ENV: "production" }).ok, true);
    for (const env of [{ VERCEL_ENV: "preview" }, { VERCEL_ENV: "development" }, { NODE_ENV: "development" }, {}, { VERCEL_ENV: "preview", NODE_ENV: "production" }]) {
      assert.deepEqual(readCashfreeConfig({ ...production, ...env }), { ok: false, problem: "production_not_allowed", names: ["CASHFREE_ENV"] }, JSON.stringify(env));
    }
  });
});
