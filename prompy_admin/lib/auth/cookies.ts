/**
 * Cookie names for staff sessions. In production they use the `__Host-` prefix
 * (browsers then require Secure, Path=/ and no Domain), so they cannot be set
 * by another site or subdomain. Local http development uses plain names,
 * because browsers refuse `__Host-` cookies without https.
 */
export const COOKIE_KEYS = [
  "session_token",
  "session_data",
  "account_data",
  "dont_remember",
  "two_factor",
  "trust_device",
] as const;

export type CookieKey = (typeof COOKIE_KEYS)[number];

export const cookieSecure = (nodeEnv: string | undefined = process.env.NODE_ENV): boolean =>
  nodeEnv === "production";

export function cookieName(key: CookieKey, secure: boolean = cookieSecure()): string {
  return `${secure ? "__Host-" : ""}padm.${key}`;
}

/** Names for Better Auth's `advanced.cookies` option. */
export function cookieOverrides(secure: boolean = cookieSecure()): Record<CookieKey, { name: string }> {
  return Object.fromEntries(COOKIE_KEYS.map((key) => [key, { name: cookieName(key, secure) }])) as Record<
    CookieKey,
    { name: string }
  >;
}

export const sessionCookieName = (secure: boolean = cookieSecure()): string => cookieName("session_token", secure);
