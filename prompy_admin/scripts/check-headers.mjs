// Checks the security headers on a running admin site (issue #58): node scripts/check-headers.mjs https://admin.example.com
// Read only: it sends GET requests for the sign-in page and robots.txt, never a sign-in.
import { STATIC_SECURITY_HEADERS, NO_STORE } from "../lib/security/headers.ts";

const base = process.argv[2];
if (!base || !/^https:\/\//.test(base)) {
  console.error("Give the https address of the admin site, for example: node scripts/check-headers.mjs https://admin.example.com");
  process.exit(2);
}

const problems = [];
const response = await fetch(new URL("/sign-in", base), { redirect: "manual" });
const header = (name) => response.headers.get(name);

for (const { key, value } of STATIC_SECURITY_HEADERS) {
  if (header(key) !== value) problems.push(`${key}: expected "${value}", got "${header(key)}"`);
}
if (header("cache-control") !== NO_STORE) problems.push(`Cache-Control: expected "${NO_STORE}", got "${header("cache-control")}"`);

const csp = header("content-security-policy") ?? "";
for (const needed of ["default-src 'self'", "frame-ancestors 'none'", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "upgrade-insecure-requests", "'strict-dynamic'"]) {
  if (!csp.includes(needed)) problems.push(`Content-Security-Policy is missing ${needed}`);
}
for (const banned of ["'unsafe-inline'", "'unsafe-eval'", " *", "http:"]) {
  if (csp.includes(banned)) problems.push(`Content-Security-Policy must not contain ${banned}`);
}
if (!/'nonce-[A-Za-z0-9+/=]+'/.test(csp)) problems.push("Content-Security-Policy has no nonce");
if (header("server")?.match(/\d/)) problems.push(`Server header shows a version: ${header("server")}`);

const robots = await (await fetch(new URL("/robots.txt", base))).text();
if (!/Disallow: \//.test(robots)) problems.push("robots.txt does not disallow everything");

console.log(`${base} answered ${response.status}`);
if (problems.length) {
  console.error(problems.map((p) => `FAIL ${p}`).join("\n"));
  process.exit(1);
}
console.log("All header checks passed.");
