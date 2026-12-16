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

  /** Creates the order at the provider and returns what the browser needs to pay. */
  createOrder(input: CreateProviderOrderInput): Promise<ProviderOrder>;

  /**
   * Checks the webhook's signature against the exact raw bytes, then parses
   * it. Throws WebhookRejectedError("signature") for a missing or wrong
   * signature, before any JSON is read, and WebhookRejectedError("malformed")
   * for a signed body that is not a payload this provider sends.
   */
  verifyAndParseWebhook(headers: Headers, rawBody: Uint8Array): VerifiedWebhook;

  /** The payments the provider holds for our order, fetched with our own credentials. */
  listOrderPayments(orderId: string): Promise<NormalizedPayment[]>;
}
