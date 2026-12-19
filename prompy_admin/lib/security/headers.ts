/**
 * Security headers for every response (issue 40).
 *
 * - STATIC_SECURITY_HEADERS never change per request; next.config.ts applies
 *   them to every path.
 * - The Content-Security-Policy needs a fresh nonce per request, and
 *   Cache-Control must not apply to static assets, so proxy.ts sets those two.
 *
 * Pure functions, no Next.js imports, so unit tests can check them.
 */

export const STATIC_SECURITY_HEADERS: { key: string; value: string }[] = [
  // Two years, subdomains included. No preload: that is a one-way decision.
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "X-Robots-Tag", value: "noindex, nofollow" },
  // CSP frame-ancestors is the real control; this covers very old browsers.
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  },
];

/** Pages, actions and API responses are never stored by a browser or a proxy. */
export const NO_STORE = "private, no-store, max-age=0";

/** A fresh, unguessable nonce for one request. */
export function createNonce(): string {
  return Buffer.from(crypto.randomUUID()).toString("base64");
}

export type CspOptions = { nonce: string; isDevelopment: boolean };

/**
 * Strict policy: scripts and styles run only with this request's nonce, and
 * `strict-dynamic` lets those scripts load the bundles Next.js needs. No
 * `unsafe-inline` in production. Development alone allows `unsafe-eval` (React
 * debugging) and inline styles (Next.js's dev tools inject them). Because inline style attributes are blocked, never
 * use `style={...}` in this app: use classes.
 */
export function buildCsp({ nonce, isDevelopment }: CspOptions): string {
  const directives = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDevelopment ? " 'unsafe-eval'" : ""}`,
    // A nonce would make the browser ignore 'unsafe-inline', so development has one or the other.
    `style-src 'self' ${isDevelopment ? "'unsafe-inline'" : `'nonce-${nonce}'`}`,
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    // Plain http://localhost would break if everything were upgraded.
    ...(isDevelopment ? [] : ["upgrade-insecure-requests"]),
  ];
  return directives.join("; ");
}
