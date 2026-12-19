import type { CreateProviderOrderInput, NormalizedPayment, ProviderOrder, VerifiedWebhook } from "./types";

/**
 * The only thing the rest of Prompy knows about a payment gateway. To add or
 * swap a gateway, write a folder under lib/payments/providers/ that
 * implements this interface and register it in registry.ts; services,
 * routes and tables do not change.
 */
export interface PaymentProvider {
  /** Short stable name, stored on orders and payments (its folder name under providers/). */
  readonly id: string;

  /** Which of the provider's accounts our keys belong to: "sandbox" takes test money only. */
  readonly environment: "sandbox" | "production";

  /** Creates the order at the provider and returns what the browser needs to pay. */
  createOrder(input: CreateProviderOrderInput): Promise<ProviderOrder>;

  /**
   * Checks the webhook's signature against the exact raw bytes, then parses
   * it. Throws WebhookRejectedError("signature") for a missing or wrong
   * signature, before any JSON is read, and WebhookRejectedError("malformed")
   * for a signed body that is not a payload this provider sends.
   */
  verifyAndParseWebhook(headers: Headers, rawBody: Uint8Array): VerifiedWebhook;

  /**
   * Makes sure our order can no longer be paid at the provider, before we
   * replace it with a new one. Returns "closed" when it can no longer be paid
   * (closed now, already expired, or never created there) and "paid" when a
   * payment already went through (the caller must not replace it). Throws
   * ProviderError when the answer is unknown, so nothing is replaced on a guess.
   */
  closeOrder(orderId: string): Promise<"closed" | "paid">;

  /** The payments the provider holds for our order, fetched with our own credentials. */
  listOrderPayments(orderId: string): Promise<NormalizedPayment[]>;
}
