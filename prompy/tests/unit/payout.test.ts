import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { describe, it } from "node:test";
import { open, payoutKey, seal } from "@/lib/server/wallet/payout-crypto";
import { checkPayoutDetails, maskPayout } from "@/lib/wallet/payout";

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

  it("refuses bad values", () => {
    for (const patch of [{ holderName: "A" }, { phone: "12345" }, { accountNumber: "12ab" }, { ifsc: "HDFC1001234" }, { method: "cash" }]) {
      assert.equal(checkPayoutDetails({ ...bank, ...patch }).ok, false, JSON.stringify(patch));
    }
    assert.equal(checkPayoutDetails(null).ok, false);
  });

  it("opens only with the same key and owner", () => {
    const key = randomBytes(32);
    const sealed = seal("secret", "user-a", key);
    assert.equal(open(sealed, "user-a", key), "secret");
    assert.ok(!sealed.includes("secret"));
    assert.throws(() => open(sealed, "user-b", key));
    assert.throws(() => open(sealed, "user-a", randomBytes(32)));
    assert.equal(payoutKey("short"), null);
    assert.equal(payoutKey(""), null);
  });
});
