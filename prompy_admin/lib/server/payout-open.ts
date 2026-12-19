import "server-only";

import { constants, createDecipheriv, createPrivateKey, privateDecrypt } from "node:crypto";

/**
 * Opens payout details the app sealed (format in prompy/lib/server/wallet/payout-crypto.ts).
 * Only this website has PAYOUT_PRIVATE_KEY (base64 of a PKCS8 DER RSA key).
 */
export type PayoutDetails = { method: "bank" | "upi"; holderName: string; phone: string; accountNumber?: string; ifsc?: string; upiId?: string };

export function openPayout(sealed: string, ownerId: string, key = process.env.PAYOUT_PRIVATE_KEY): PayoutDetails | null {
  try {
    const [version, ...parts] = sealed.split(".");
    if (version !== "v1" || parts.length !== 4 || !key?.trim()) return null;
    const [wrapped, iv, tag, body] = parts.map((part) => Buffer.from(part, "base64"));
    const privateKey = createPrivateKey({ key: Buffer.from(key.trim(), "base64"), format: "der", type: "pkcs8" });
    const secret = privateDecrypt({ key: privateKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, wrapped!);
    const decipher = createDecipheriv("aes-256-gcm", secret, iv!, { authTagLength: 16 });
    decipher.setAAD(Buffer.from(ownerId));
    decipher.setAuthTag(tag!);
    return JSON.parse(Buffer.concat([decipher.update(body!), decipher.final()]).toString("utf8")) as PayoutDetails;
  } catch {
    // A wrong key or a damaged value; the page says it could not be read.
    return null;
  }
}
