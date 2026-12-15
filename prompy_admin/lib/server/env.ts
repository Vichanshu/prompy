import "server-only";

import { checkAuthSecret, checkEnv, resolveBaseUrl, type DbEnvironment } from "./env-rules";

const read = (name: string) => process.env[name]?.trim() || undefined;

let cached: { dbEnvironment: DbEnvironment } | undefined;

/**
 * Validated server configuration, read when first needed (not at import, so
 * `next build` cannot crash on it). Throws with problems that name variables
 * and never print values.
 */
export function adminEnv() {
  if (!cached) {
    const result = checkEnv(process.env);
    if (!result.ok) throw new Error(`Admin website environment is invalid: ${result.problems.join(" ")}`);
    cached = { dbEnvironment: result.dbEnvironment };
  }
  return cached;
}

/** The limited-role connection string (issue 41). Fails by name only. */
export function requireDatabaseUrl(): string {
  adminEnv();
  const value = read("DATABASE_URL");
  if (!value) throw new Error("DATABASE_URL is not set.");
  return value;
}

/** Staff sign-in configuration. Fails by variable name only, never prints a value. */
export function authEnv() {
  adminEnv();
  return {
    secret: checkAuthSecret(read("ADMIN_AUTH_SECRET")),
    baseUrl: resolveBaseUrl(process.env),
    resendApiKey: read("RESEND_API_KEY"),
    emailFrom: read("ADMIN_EMAIL_FROM"),
  };
}
