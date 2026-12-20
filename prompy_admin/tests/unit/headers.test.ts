import assert from "node:assert/strict";
import { test } from "node:test";
import { buildCsp, createNonce, NO_STORE, STATIC_SECURITY_HEADERS } from "@/lib/security/headers";

const header = (name: string) => STATIC_SECURITY_HEADERS.find((h) => h.key === name)?.value;

test("nonces are unique and base64", () => {
  const a = createNonce();
  const b = createNonce();
  assert.notEqual(a, b);
  assert.match(a, /^[A-Za-z0-9+/]+=*$/);
});

test("production CSP is strict", () => {
  const csp = buildCsp({ nonce: "abc", isDevelopment: false });
  assert.match(csp, /script-src 'self' 'nonce-abc' 'strict-dynamic'(;|$)/);
  assert.match(csp, /style-src 'self' 'nonce-abc'(;|$)/);
  assert.ok(csp.includes("frame-ancestors 'none'"));
  assert.ok(csp.includes("object-src 'none'"));
  assert.ok(csp.includes("base-uri 'self'"));
  assert.ok(csp.includes("form-action 'self'"));
  assert.ok(csp.includes("default-src 'self'"));
  assert.ok(csp.includes("upgrade-insecure-requests"));
  assert.ok(!csp.includes("unsafe-inline"));
  assert.ok(!csp.includes("unsafe-eval"));
});

test("only development allows unsafe-eval and plain http", () => {
  const csp = buildCsp({ nonce: "abc", isDevelopment: true });
  // Next.js's dev tools inject inline styles; production keeps the nonce (asserted above).
  assert.match(csp, /style-src 'self' 'unsafe-inline'(;|$)/);
  assert.ok(csp.includes("'unsafe-eval'"));
  assert.ok(!csp.includes("upgrade-insecure-requests"));
  assert.doesNotMatch(csp, /script-src[^;]*unsafe-inline/);
});

test("static headers cover the issue's list", () => {
  assert.match(header("Strict-Transport-Security") ?? "", /^max-age=\d{8,}; includeSubDomains$/);
  assert.equal(header("X-Content-Type-Options"), "nosniff");
  assert.equal(header("Referrer-Policy"), "no-referrer");
  assert.equal(header("X-Robots-Tag"), "noindex, nofollow");
  assert.equal(header("X-Frame-Options"), "DENY");
  assert.equal(NO_STORE, "private, no-store, max-age=0");
});
