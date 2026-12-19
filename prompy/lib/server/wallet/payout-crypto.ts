import "server-only";
import { constants, createCipheriv, createPublicKey, publicEncrypt, randomBytes, type KeyObject } from "node:crypto";

/**
 * Payout details are sealed with a public key: a fresh AES-256-GCM key per
 * value, itself wrapped with RSA-OAEP. Only the admin website holds the private
 * key, so this app cannot read what it stored. The owner's id is bound into
 * each value, so a sealed value copied to another user does not open.
 */

/** PAYOUT_PUBLIC_KEY: base64 of a DER (SPKI) RSA public key of 2048 bits or more. */
export function payoutKey(value = process.env.PAYOUT_PUBLIC_KEY): KeyObject | null {
  if (!value?.trim()) return null;
  try {
    const key = createPublicKey({ key: Buffer.from(value.trim(), "base64"), format: "der", type: "spki" });
    return key.asymmetricKeyType === "rsa" && (key.asymmetricKeyDetails?.modulusLength ?? 0) >= 2048 ? key : null;
  } catch {
    return null;
  }
}

export function seal(plain: string, ownerId: string, key: KeyObject): string {
  const secret = randomBytes(32);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secret, iv);
  cipher.setAAD(Buffer.from(ownerId));
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const wrapped = publicEncrypt({ key, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, secret);
  return ["v1", wrapped, iv, cipher.getAuthTag(), body].map((part) => (typeof part === "string" ? part : part.toString("base64"))).join(".");
}
