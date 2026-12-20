import "server-only";
import type { PaymentProvider } from "./provider";
import { readPaymentsConfig } from "./config";
import { createCashfreeProvider } from "./providers/cashfree";
import { readCashfreeConfig } from "./providers/cashfree/config";

/**
 * Maps a provider name to its adapter. To add a gateway: write its folder
 * under providers/, add one line here, and set PAYMENT_PROVIDER. Nothing else
 * in the app changes.
 */
type Factory = (env: NodeJS.ProcessEnv) => PaymentProvider | null;

const factories: Record<string, Factory> = {
  cashfree: (env) => {
    const result = readCashfreeConfig(env);
    return result.ok ? createCashfreeProvider(result.config) : null;
  },
};

const built = new Map<string, PaymentProvider | null>();

/**
 * A configured provider by name, or null (unknown name or missing/unsafe
 * credentials). Webhooks use this, so an event from a provider we have just
 * switched away from can still be processed while its keys are set.
 */
export function getProviderByName(name: string): PaymentProvider | null {
  if (!Object.hasOwn(factories, name)) return null;
  if (!built.has(name)) built.set(name, factories[name](process.env));
  return built.get(name) ?? null;
}

export type ActivePayments = { provider: PaymentProvider; feeBps: number };

/** What is stored on a new order or top-up. Only "live" ones ever count as revenue. */
export const storedEnvironment = (provider: PaymentProvider): "sandbox" | "live" =>
  provider.environment === "production" ? "live" : "sandbox";

/** The provider new checkouts use, with the fee rate, or null when payments are off or misconfigured. */
export function getActivePayments(): ActivePayments | null {
  const config = readPaymentsConfig(process.env);
  if (!config.ok) return null;
  const provider = getProviderByName(config.providerId);
  return provider ? { provider, feeBps: config.feeBps } : null;
}
