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
