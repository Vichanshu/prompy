import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Cashfree signs a webhook with HMAC-SHA256, Base64, keyed with the account's
 * client secret, over the x-webhook-timestamp header followed directly by the
 * exact raw body (no separator; Cashfree's SDK does the same). Pure.
 *
 * There is deliberately no timestamp tolerance: Cashfree retries later, and a
 * replay of a genuine event is harmless because events are deduplicated.
 */
export function verifyCashfreeSignature(input: {
  secret: string;
  timestamp: string | null;
  signature: string | null;
  rawBody: Uint8Array;
}): boolean {
  const { secret, timestamp, signature, rawBody } = input;
  if (!secret || !timestamp || !signature) return false;
  if (!/^\d{1,20}$/.test(timestamp)) return false;
  if (signature.length > 128) return false;

  const expected = Buffer.from(createHmac("sha256", secret).update(timestamp, "utf8").update(rawBody).digest("base64"), "utf8");
  // Compare the Base64 text itself (not a decoded form), so padding tricks or extra
  // characters can never match, and do it in constant time.
  const given = Buffer.from(signature, "utf8");
  if (given.length !== expected.length) return false;
  return timingSafeEqual(given, expected);
}
