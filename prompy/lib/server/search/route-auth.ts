import "server-only";
import { timingSafeEqual } from "node:crypto";

/** Secrets shorter than this never authorize anything. */
export const MIN_SECRET_LENGTH = 32;

/**
 * True when the Authorization header is exactly `Bearer <secret>`, compared
 * in constant time. A missing or short secret always fails closed.
 */
export function bearerMatches(header: string | null, secret: string | undefined): boolean {
  if (!secret || secret.length < MIN_SECRET_LENGTH) return false;
  const given = Buffer.from(header ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
