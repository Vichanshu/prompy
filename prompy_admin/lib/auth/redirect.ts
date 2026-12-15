/**
 * A `next` address from a query string or form, accepted only when it is a
 * path on this site. Everything else (another host, a scheme, protocol-relative
 * `//x`, backslashes, control characters) becomes the fallback, so the
 * sign-in pages cannot be used to send someone elsewhere.
 */
export function safeNext(value: unknown, fallback = "/"): string {
  if (typeof value !== "string") return fallback;
  if (value.length === 0 || value.length > 200) return fallback;
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return fallback;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\\]/.test(value)) return fallback;
  // Keep people out of a sign-in loop.
  if (/^\/(sign-in|invite|reset|forgot-password)(\/|\?|$)/.test(value)) return fallback;
  return value;
}
