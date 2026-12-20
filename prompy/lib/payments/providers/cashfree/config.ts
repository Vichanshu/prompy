/**
 * Cashfree settings read from the environment (names only in docs and logs).
 * Pure: takes the environment as an argument so it can be unit tested.
 *
 * Production keys are accepted only on a production deployment, so a preview
 * or a laptop can never charge real cards by mistake.
 */

export type CashfreeConfig = {
  clientId: string;
  clientSecret: string;
  environment: "sandbox" | "production";
};

export type CashfreeConfigResult =
  | { ok: true; config: CashfreeConfig }
  | { ok: false; problem: "missing" | "bad_environment" | "production_not_allowed"; names: string[] };

type Env = Record<string, string | undefined>;

const value = (env: Env, name: string) => env[name]?.trim() || undefined;

const isProductionDeployment = (env: Env) =>
  value(env, "VERCEL_ENV") ? value(env, "VERCEL_ENV") === "production" : value(env, "NODE_ENV") === "production";

export function readCashfreeConfig(env: Env): CashfreeConfigResult {
  const clientId = value(env, "CASHFREE_CLIENT_ID");
  const clientSecret = value(env, "CASHFREE_CLIENT_SECRET");
  const missing = [
    ...(clientId ? [] : ["CASHFREE_CLIENT_ID"]),
    ...(clientSecret ? [] : ["CASHFREE_CLIENT_SECRET"]),
  ];
  if (missing.length) return { ok: false, problem: "missing", names: missing };

  const environment = value(env, "CASHFREE_ENV") ?? "sandbox";
  if (environment !== "sandbox" && environment !== "production") {
    return { ok: false, problem: "bad_environment", names: ["CASHFREE_ENV"] };
  }
  if (environment === "production" && !isProductionDeployment(env)) {
    return { ok: false, problem: "production_not_allowed", names: ["CASHFREE_ENV"] };
  }
  return { ok: true, config: { clientId: clientId!, clientSecret: clientSecret!, environment } };
}
