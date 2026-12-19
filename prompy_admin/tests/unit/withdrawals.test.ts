import assert from "node:assert/strict";
import { constants, createCipheriv, generateKeyPairSync, publicEncrypt, randomBytes } from "node:crypto";
import { describe, it } from "node:test";

import { openPayout } from "@/lib/server/payout-open";
import { parseStatus, paySchema, withdrawalErrorKey } from "@/lib/withdrawals/rules";

describe("withdrawal rules", () => {
  it("reads database refusals, the longer code first", () => {
    assert.equal(withdrawalErrorKey(new Error("prompy_withdrawal_reference_used")), "withdrawal_reference_used");
    assert.equal(withdrawalErrorKey(new Error("prompy_withdrawal_reference")), "withdrawal_reference");
    assert.equal(withdrawalErrorKey(new Error("something else")), null);
  });

  it("accepts only a plain transfer reference and known statuses", () => {
    const form = { target: "0198c6c2-7f5a-7c10-9d3e-5b1a2c3d4e5f", expected: "2026-01-01T00:00:00.000Z", confirm: "yes", reference: "UTR123456" };
    assert.equal(paySchema.safeParse(form).success, true);
    assert.equal(paySchema.safeParse({ ...form, reference: "a b c d e f" }).success, false);
    assert.equal(parseStatus("paid"), "paid");
    assert.equal(parseStatus("anything"), "requested");
  });

  it("opens what the app sealed, only with the private key and the same owner", () => {
    const pair = generateKeyPairSync("rsa", { modulusLength: 2048, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "der" } });
    const secret = randomBytes(32);
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", secret, iv);
    cipher.setAAD(Buffer.from("user-a"));
    const body = Buffer.concat([cipher.update(JSON.stringify({ method: "upi", upiId: "a@b" })), cipher.final()]);
    const wrapped = publicEncrypt({ key: pair.publicKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, secret);
    const sealed = ["v1", ...[wrapped, iv, cipher.getAuthTag(), body].map((part) => part.toString("base64"))].join(".");
    const key = pair.privateKey.toString("base64");
    assert.equal(openPayout(sealed, "user-a", key)?.upiId, "a@b");
    assert.equal(openPayout(sealed, "user-b", key), null);
    assert.equal(openPayout(sealed, "user-a", ""), null);
  });
});
