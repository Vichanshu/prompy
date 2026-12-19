import assert from "node:assert/strict";
import { test } from "node:test";
import { buildCsp } from "@/lib/security/headers";
import { cspProblems, robotsDisallowsAll } from "@/lib/security/live-check";

const good = buildCsp({ nonce: "YWJjZGVm", isDevelopment: false });

test("the policy the site builds passes the live check", () => {
  assert.deepEqual(cspProblems(good), []);
});

test("a policy that loses only the script nonce fails, even though the style nonce is there", () => {
  const weakened = good.replace(/script-src [^;]*/, "script-src 'self' 'strict-dynamic'");
  assert.ok(cspProblems(weakened).includes("script-src has no nonce"));
});

test("a policy that loses strict-dynamic, a directive or adds a weakness fails", () => {
  assert.ok(cspProblems(good.replace(" 'strict-dynamic'", "")).includes("script-src is missing 'strict-dynamic'"));
  assert.ok(cspProblems(good.replace("frame-ancestors 'none'", "frame-ancestors *")).length > 0);
  assert.ok(cspProblems(`${good}; img-src 'unsafe-inline'`).some((p) => p.includes("unsafe-inline")) || cspProblems(good.replace("style-src", "style-src 'unsafe-inline'")).some((p) => p.includes("unsafe-inline")));
  assert.ok(cspProblems(good.replace("; upgrade-insecure-requests", "")).includes("upgrade-insecure-requests is missing"));
  assert.ok(cspProblems("").length > 5);
});

test("robots.txt must disallow everything for every crawler", () => {
  assert.equal(robotsDisallowsAll("User-agent: *\nDisallow: /\n"), true);
  assert.equal(robotsDisallowsAll("User-agent: *\r\nDisallow: / # all\r\n"), true);
  assert.equal(robotsDisallowsAll("User-agent: *\nDisallow: /private\n"), false);
  assert.equal(robotsDisallowsAll("User-agent: Googlebot\nDisallow: /\n"), false);
  assert.equal(robotsDisallowsAll("User-agent: Googlebot\nDisallow: /\n\nUser-agent: *\nDisallow: /tmp\n"), false);
  assert.equal(robotsDisallowsAll("User-agent: Googlebot\nUser-agent: *\nDisallow: /\n"), true);
  assert.equal(robotsDisallowsAll(""), false);
});
