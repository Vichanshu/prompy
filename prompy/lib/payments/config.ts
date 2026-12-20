import { isValidFeeBps } from "./fees";

/**
 * Provider-neutral payment settings from the environment. Pure (the environment
 * is an argument) so it can be unit tested. Provider credentials are read by
 * each provider's own config file, never here.
 *
 *   PAYMENT_PROVIDER   which adapter to use (its folder name under providers/); unset means payments are off
 *   PLATFORM_FEE_BPS   Prompy's fee in basis points (2000 = 20%); default 2000 until the owner decides
 */

export const DEFAULT_FEE_BPS = 2000;

export type PaymentsConfig =
  | { ok: true; providerId: string; feeBps: number }
  | { ok: false; problem: "off" | "bad_fee" };

type Env = Record<string, string | undefined>;

export function readPaymentsConfig(env: Env): PaymentsConfig {
  const providerId = env.PAYMENT_PROVIDER?.trim().toLowerCase();
  if (!providerId) return { ok: false, problem: "off" };

  const rawFee = env.PLATFORM_FEE_BPS?.trim();
  const feeBps = rawFee === undefined || rawFee === "" ? DEFAULT_FEE_BPS : /^\d{1,5}$/.test(rawFee) ? Number(rawFee) : NaN;
  // A mistyped fee turns payments off rather than charging with a wrong split.
  if (!isValidFeeBps(feeBps)) return { ok: false, problem: "bad_fee" };
  return { ok: true, providerId, feeBps };
}
