import assert from "node:assert/strict";
import { test } from "node:test";
import { checkEnv } from "@/lib/server/env-rules";

const problems = (source: Record<string, string | undefined>) => {
  const result = checkEnv(source);
  return result.ok ? [] : result.problems;
};

test("production deployments must use the production database", () => {
  assert.equal(checkEnv({ VERCEL_ENV: "production", NODE_ENV: "production", ADMIN_DB_ENVIRONMENT: "production" }).ok, true);
  assert.equal(problems({ VERCEL_ENV: "production", NODE_ENV: "production" }).length, 1);
  assert.match(
    problems({ VERCEL_ENV: "production", NODE_ENV: "production", ADMIN_DB_ENVIRONMENT: "test" })[0],
    /may only use "production"/,
  );
});

test("previews can never use the production database", () => {
  assert.equal(checkEnv({ VERCEL_ENV: "preview", NODE_ENV: "production", ADMIN_DB_ENVIRONMENT: "test" }).ok, true);
  assert.match(
    problems({ VERCEL_ENV: "preview", NODE_ENV: "production", ADMIN_DB_ENVIRONMENT: "production" })[0],
    /may only use "test"/,
  );
  assert.equal(problems({ VERCEL_ENV: "preview", NODE_ENV: "production" }).length, 1);
});

test("local development defaults to test and refuses production", () => {
  assert.equal(checkEnv({ NODE_ENV: "development" }).ok, true);
  assert.equal(checkEnv({ NODE_ENV: "test", ADMIN_DB_ENVIRONMENT: "test" }).ok, true);
  assert.match(problems({ NODE_ENV: "development", ADMIN_DB_ENVIRONMENT: "production" })[0], /may only use "test"/);
});

test("a self-hosted production run must declare its database", () => {
  assert.match(problems({ NODE_ENV: "production" })[0], /not set/);
  assert.equal(checkEnv({ NODE_ENV: "production", ADMIN_DB_ENVIRONMENT: "production" }).ok, true);
});

test("an unknown ADMIN_DB_ENVIRONMENT value is refused", () => {
  assert.ok(problems({ NODE_ENV: "development", ADMIN_DB_ENVIRONMENT: "prod" }).some((p) => /must be "production" or "test"/.test(p)));
});

test("secret-looking NEXT_PUBLIC_ variables are refused, without printing values", () => {
  const found = problems({ NODE_ENV: "development", NEXT_PUBLIC_DATABASE_URL: "postgres://user:hunter2@host/db" });
  assert.equal(found.length, 1);
  assert.match(found[0], /NEXT_PUBLIC_DATABASE_URL/);
  assert.ok(!found[0].includes("hunter2"));
  assert.equal(checkEnv({ NODE_ENV: "development", NEXT_PUBLIC_SITE_NAME: "Admin" }).ok, true);
});

import { checkAuthSecret, resolveBaseUrl } from "@/lib/server/env-rules";

test("the admin address comes from configuration, never a request", () => {
  assert.equal(resolveBaseUrl({ ADMIN_URL: "https://admin.prompy.tech/" }), "https://admin.prompy.tech");
  assert.equal(resolveBaseUrl({ ADMIN_URL: "admin.prompy.tech" }), "https://admin.prompy.tech");
  assert.equal(resolveBaseUrl({ VERCEL_ENV: "production", VERCEL_PROJECT_PRODUCTION_URL: "prompy-admin.vercel.app" }), "https://prompy-admin.vercel.app");
  assert.equal(resolveBaseUrl({ VERCEL_ENV: "preview", VERCEL_BRANCH_URL: "prompy-admin-git-x.vercel.app" }), "https://prompy-admin-git-x.vercel.app");
  assert.equal(resolveBaseUrl({ NODE_ENV: "development" }), "http://localhost:3100");
});

test("a production address must be set and use https", () => {
  assert.throws(() => resolveBaseUrl({ VERCEL_ENV: "production" }), /ADMIN_URL is not set/);
  assert.throws(() => resolveBaseUrl({ NODE_ENV: "production" }), /ADMIN_URL is not set/);
  assert.throws(() => resolveBaseUrl({ ADMIN_URL: "http://admin.prompy.tech", NODE_ENV: "production" }), /https/);
  assert.throws(() => resolveBaseUrl({ ADMIN_URL: "http://localhost:3100", NODE_ENV: "production" }), /https/);
});

test("the auth secret must be long, and an error never prints it", () => {
  assert.throws(() => checkAuthSecret(undefined), /ADMIN_AUTH_SECRET/);
  assert.throws(() => checkAuthSecret("too-short"), (error: Error) => !error.message.includes("too-short"));
  assert.equal(checkAuthSecret("x".repeat(32)), "x".repeat(32));
});
