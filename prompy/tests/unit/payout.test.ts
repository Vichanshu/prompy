import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { payoutKey, seal } from "@/lib/server/wallet/payout-crypto";
import { openSealed, testKeys } from "../support/payout-keys";
import { checkPayoutDetails, maskPayout, withdrawableMinor } from "@/lib/wallet/payout";

const bank = { method: "bank", holderName: "  Asha   Rao ", phone: "+91 98765 43210", accountNumber: "1234 5678 9012", ifsc: "hdfc0001234" };

describe("payout details", () => {
  it("tidies and accepts bank and UPI details, and masks them", () => {
    const checked = checkPayoutDetails(bank);
    assert.ok(checked.ok);
    assert.deepEqual(checked.details, { method: "bank", holderName: "Asha Rao", phone: "9876543210", accountNumber: "123456789012", ifsc: "HDFC0001234" });
    assert.equal(maskPayout(checked.details), "Bank account ending 9012, IFSC HDFC0001234");
    const upi = checkPayoutDetails({ method: "upi", holderName: "Asha Rao", phone: "9876543210", upiId: "Asha.Rao@okhdfc" });
    assert.ok(upi.ok);
    assert.equal(maskPayout(upi.details), "UPI as•••@okhdfc");
  });

  it("hides part of a very short UPI name", () => {
    assert.equal(maskPayout({ method: "upi", holderName: "Al", phone: "9876543210", upiId: "ab@okhdfc" }), "UPI a•••@okhdfc");
  });

  it("refuses bad values", () => {
    for (const patch of [{ holderName: "A" }, { phone: "12345" }, { accountNumber: "12ab" }, { ifsc: "HDFC1001234" }, { method: "cash" }]) {
      assert.equal(checkPayoutDetails({ ...bank, ...patch }).ok, false, JSON.stringify(patch));
    }
    assert.equal(checkPayoutDetails(null).ok, false);
  });

  it("seals so only the private key and the same owner open it", () => {
    const keys = testKeys();
    const sealed = seal("secret", "user-a", payoutKey(keys.publicKey)!);
    assert.equal(openSealed(sealed, "user-a", keys.privateKey), "secret");
    assert.ok(!sealed.includes("secret"));
    assert.throws(() => openSealed(sealed, "user-b", keys.privateKey));
    assert.throws(() => openSealed(sealed, "user-a", testKeys().privateKey));
    assert.equal(payoutKey("short"), null);
    assert.equal(payoutKey(""), null);
  });

  it("holds back recent sales and anything owed", () => {
    assert.equal(withdrawableMinor({ earningsMinor: 50_000, spendMinor: 0, recentSalesMinor: 20_000 }), 30_000);
    assert.equal(withdrawableMinor({ earningsMinor: 50_000, spendMinor: -15_000, recentSalesMinor: 0 }), 35_000);
    assert.equal(withdrawableMinor({ earningsMinor: 10_000, spendMinor: 500, recentSalesMinor: 20_000 }), 0);
  });
});
