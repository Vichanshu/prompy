type Env = Record<string, string | undefined>;

/**
 * Whether events are collected (issue #100). Off unless ANALYTICS_ENABLED is
 * "on", and then only on the Vercel production deployment: previews and laptops
 * can point at the production database. ANALYTICS_ALLOW_LOCAL=on allows a run
 * outside Vercel, for tests against a test database.
 */
export function collectionOn(env: Env): boolean {
  if (env.ANALYTICS_ENABLED?.trim() !== "on") return false;
  const deployment = env.VERCEL_ENV?.trim();
  return deployment ? deployment === "production" : env.ANALYTICS_ALLOW_LOCAL?.trim() === "on";
}

export const LIMITS = { perVisitorMinute: 60, perDay: 20_000 };
/** The whole site's counter for the day in api_rate_limit. */
export const DAY_KEY = "events:d";
