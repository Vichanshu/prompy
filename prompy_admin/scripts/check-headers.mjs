// Checks the security headers on a running admin site (issue #58): node scripts/check-headers.mjs https://admin.example.com
// Read only: it sends GET requests for the sign-in page and robots.txt, never a sign-in.
import { STATIC_SECURITY_HEADERS, NO_STORE } from "../lib/security/headers.ts";
import { cspProblems, robotsDisallowsAll } from "../lib/security/live-check.ts";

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

for (const problem of cspProblems(header("content-security-policy") ?? "")) problems.push(`Content-Security-Policy: ${problem}`);
if (header("server")?.match(/\d/)) problems.push(`Server header shows a version: ${header("server")}`);

const robots = await (await fetch(new URL("/robots.txt", base))).text();
if (!robotsDisallowsAll(robots)) problems.push("robots.txt does not disallow everything");

console.log(`${base} answered ${response.status}`);
if (problems.length) {
  console.error(problems.map((p) => `FAIL ${p}`).join("\n"));
  process.exit(1);
}
console.log("All header checks passed.");
