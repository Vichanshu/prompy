/**
 * Provider-neutral payment types. Nothing in this file (or anywhere outside
 * lib/payments/providers/<name>/) may mention a gateway's field names: each
 * adapter converts its own payloads into these types.
 */

/** What the browser needs to open a provider's payment window. */
export type CheckoutSession = {
  provider: string;
  /** Which of the provider's environments the keys belong to. */
  environment: "sandbox" | "production";
  /** The provider's one-time payment session token for this order. */
  token: string;
};

export type CreateProviderOrderInput = {
  /** Our order id (a UUID). Providers use it as their own order reference. */
  orderId: string;
  amountMinor: number;
  currency: string;
  /** Our own id for the buyer, for providers that need a customer reference. No contact details are shared. */
  buyerId: string;
  /** Where the provider sends the buyer afterwards. Never grants access. */
  returnUrl: string;
  /**
   * Where the provider posts webhooks, or null when our origin is not https
   * (a local run): the webhook address is then set in the provider's dashboard.
   */
  notifyUrl: string | null;
  expiresAt: Date;
};

export type ProviderOrder = {
  /** The provider's own id for the order (stored in purchase_order.provider_order_id). */
  providerOrderId: string;
  checkout: CheckoutSession;
};

export type PaymentOutcome = "captured" | "failed" | "pending";

/** One payment attempt, as reported by a verified webhook or by the provider's API. */
export type NormalizedPayment = {
  /** Our order id. */
  orderId: string;
  providerPaymentId: string;
  outcome: PaymentOutcome;
  amountMinor: number;
  currency: string;
  method: string | null;
  /** A short provider code for a failed attempt, never a message with personal data. */
  errorCode: string | null;
};

export type NormalizedEvent =
  | { kind: "payment"; payment: NormalizedPayment }
  /** The buyer's dispute was finally decided against the merchant (a chargeback). */
  | { kind: "dispute_lost"; orderId: string; disputeId: string; providerPaymentId?: string | null }
  /**
   * Understood but needs no action. `flag` marks events staff should look at
   * (for example a dispute whose outcome we cannot classify).
   */
  | { kind: "ignored"; reason: string; flag?: boolean };

export type VerifiedWebhook = {
  /** Unique per delivery payload; the dedupe key. */
  eventId: string;
  eventType: string;
  event: NormalizedEvent;
  /** What may be stored of the payload: ids, status, amount, currency. No contact or card details. */
  summary: Record<string, string | number | boolean | null>;
};

/** The signature is missing or wrong, or the body is not what the provider sends. */
export class WebhookRejectedError extends Error {
  readonly reason: "signature" | "malformed";

  constructor(reason: "signature" | "malformed") {
    super(`webhook rejected: ${reason}`);
    this.name = "WebhookRejectedError";
    this.reason = reason;
  }
}

/** The provider's API failed or answered something unexpected. Messages carry no keys or response bodies. */
export class ProviderError extends Error {
  readonly retryable: boolean;

  constructor(message: string, retryable = true) {
    super(message);
    this.name = "ProviderError";
    this.retryable = retryable;
  }
}
