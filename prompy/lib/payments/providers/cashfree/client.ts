import "server-only";
import { Cashfree, CFEnvironment } from "cashfree-pg";
import { ProviderError, type CheckoutSession, type ProviderOrder } from "../../types";
import type { CashfreeConfig } from "./config";
import { expiredOrderState } from "./finality";
import { minorToRupees } from "./money";

/**
 * The only file that imports the Cashfree SDK (a unit test enforces it). It
 * turns SDK calls into our own types and our own errors, so nothing from the
 * SDK leaks out and no error message carries a key or a response body.
 *
 * Settings that matter:
 * - Error analytics is switched off: by default the SDK reports exceptions to
 *   Cashfree's Sentry project, which Prompy does not want.
 * - Every call has a timeout (axios has none by default).
 * - Order creation sends our order id as the idempotency key, so a retry
 *   after a timeout can never create a second order.
 */

const REQUEST_TIMEOUT_MS = 10_000;

let cached: { key: string; sdk: Cashfree } | null = null;

function sdkFor(config: CashfreeConfig): Cashfree {
  const key = `${config.environment}:${config.clientId}:${config.clientSecret.length}`;
  if (cached?.key !== key) {
    const environment = config.environment === "production" ? CFEnvironment.PRODUCTION : CFEnvironment.SANDBOX;
    cached = {
      key,
      sdk: new Cashfree(environment, config.clientId, config.clientSecret, undefined, undefined, undefined, false),
    };
  }
  return cached.sdk;
}

/** Status of an SDK (axios) error, without reading its message or body. */
function statusOf(error: unknown): number | null {
  const status = (error as { response?: { status?: unknown } } | null)?.response?.status;
  return typeof status === "number" ? status : null;
}

function toProviderError(action: string, error: unknown): ProviderError {
  const status = statusOf(error);
  // A 4xx other than rate limiting will not succeed on retry.
  const retryable = status === null || status >= 500 || status === 429;
  return new ProviderError(`cashfree ${action} failed${status ? ` (${status})` : ""}`, retryable);
}

const REQUEST = { timeout: REQUEST_TIMEOUT_MS };

/**
 * Cashfree requires a customer id and phone on every order. Prompy holds no
 * phone number and shares no contact details with the gateway, so the id is
 * our own opaque buyer id and the phone is a fixed placeholder. If Cashfree
 * ever needs real numbers (for example in production), collect one at
 * checkout and pass it here instead.
 */
const PLACEHOLDER_PHONE = "0000000000";

/** Cashfree accepts letters, digits, underscore and hyphen, up to 50 characters. */
const customerIdFor = (buyerId: string) => buyerId.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 50);

export type CashfreeOrderInput = {
  buyerId: string;
  orderId: string;
  amountMinor: number;
  currency: string;
  returnUrl: string;
  notifyUrl: string | null;
  expiresAt: Date;
};

function toProviderOrder(config: CashfreeConfig, data: { cf_order_id?: unknown; payment_session_id?: unknown }): ProviderOrder {
  const cfOrderId = data.cf_order_id === undefined || data.cf_order_id === null ? "" : String(data.cf_order_id);
  const token = typeof data.payment_session_id === "string" ? data.payment_session_id : "";
  if (!cfOrderId || !token) throw new ProviderError("cashfree answered without an order", false);
  const checkout: CheckoutSession = { provider: "cashfree", environment: config.environment, token };
  return { providerOrderId: cfOrderId, checkout };
}

export async function createCashfreeOrder(config: CashfreeConfig, input: CashfreeOrderInput): Promise<ProviderOrder> {
  const sdk = sdkFor(config);
  const request = {
    order_id: input.orderId,
    order_amount: minorToRupees(input.amountMinor),
    order_currency: input.currency,
    customer_details: { customer_id: customerIdFor(input.buyerId), customer_phone: PLACEHOLDER_PHONE },
    order_expiry_time: input.expiresAt.toISOString(),
    order_meta: { return_url: input.returnUrl, ...(input.notifyUrl ? { notify_url: input.notifyUrl } : {}) },
  };
  try {
    const response = await sdk.PGCreateOrder(request, input.orderId, input.orderId, REQUEST);
    return toProviderOrder(config, response.data);
  } catch (error) {
    if (error instanceof ProviderError) throw error;
    // Same order id already exists (an earlier attempt succeeded): read it back.
    if (statusOf(error) === 409) {
      try {
        const existing = await sdk.PGFetchOrder(input.orderId, input.orderId, undefined, REQUEST);
        if (existing.data.order_status === "ACTIVE") return toProviderOrder(config, existing.data);
      } catch {
        // fall through to the original failure
      }
    }
    throw toProviderError("create order", error);
  }
}

/**
 * Terminates our order at Cashfree so its payment session can no longer be
 * used. If Cashfree refuses (a payment is in progress or done), read the order
 * back: PAID means leave it alone; TERMINATED, or an order Cashfree does not
 * have, cannot be paid; EXPIRED counts only when every attempt has ended.
 * Anything else is an unknown state and fails.
 */
export async function closeCashfreeOrder(config: CashfreeConfig, orderId: string): Promise<"closed" | "paid"> {
  const sdk = sdkFor(config);
  try {
    const response = await sdk.PGTerminateOrder(orderId, { order_status: "TERMINATED" }, orderId, undefined, REQUEST);
    if (response.data.order_status === "TERMINATED") return "closed";
  } catch (error) {
    if (statusOf(error) === 404) return "closed";
  }
  try {
    const existing = await sdk.PGFetchOrder(orderId, orderId, undefined, REQUEST);
    const status = existing.data.order_status;
    if (status === "PAID") return "paid";
    if (status === "TERMINATED") return "closed";
    if (status === "EXPIRED") {
      // An attempt started before expiry can still succeed: ask what happened to every attempt.
      const attempts = await sdk.PGOrderFetchPayments(orderId, undefined, undefined, REQUEST);
      const state = expiredOrderState(attempts.data);
      if (state !== "unknown") return state;
    }
  } catch (error) {
    if (statusOf(error) === 404) return "closed";
    throw toProviderError("close order", error);
  }
  throw new ProviderError("cashfree order could not be closed", true);
}

/** The raw payment entities Cashfree holds for an order. */
export async function fetchCashfreeOrderPayments(config: CashfreeConfig, orderId: string): Promise<unknown[]> {
  try {
    const response = await sdkFor(config).PGOrderFetchPayments(orderId, undefined, undefined, REQUEST);
    return Array.isArray(response.data) ? response.data : [];
  } catch (error) {
    // No payments yet can be a 404 on some accounts: treat it as none, not a failure.
    if (statusOf(error) === 404) return [];
    throw toProviderError("fetch payments", error);
  }
}
