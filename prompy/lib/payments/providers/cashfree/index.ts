import "server-only";
import { WebhookRejectedError, ProviderError, type CreateProviderOrderInput, type NormalizedPayment } from "../../types";
import type { PaymentProvider } from "../../provider";
import { closeCashfreeOrder, createCashfreeOrder, fetchCashfreeOrderPayments } from "./client";
import type { CashfreeConfig } from "./config";
import { normalizeCashfreePayment, parseCashfreeWebhook } from "./events";
import { verifyCashfreeSignature } from "./signature";

/** The Cashfree implementation of PaymentProvider. Everything Cashfree-specific stays in this folder. */
export function createCashfreeProvider(config: CashfreeConfig): PaymentProvider {
  return {
    id: "cashfree",
    environment: config.environment,

    createOrder(input: CreateProviderOrderInput) {
      return createCashfreeOrder(config, input);
    },

    closeOrder(orderId) {
      return closeCashfreeOrder(config, orderId);
    },

    verifyAndParseWebhook(headers, rawBody) {
      const valid = verifyCashfreeSignature({
        secret: config.clientSecret,
        timestamp: headers.get("x-webhook-timestamp"),
        signature: headers.get("x-webhook-signature"),
        rawBody,
      });
      if (!valid) throw new WebhookRejectedError("signature");
      return parseCashfreeWebhook(rawBody);
    },

    async listOrderPayments(orderId): Promise<NormalizedPayment[]> {
      const entities = await fetchCashfreeOrderPayments(config, orderId);
      const payments: NormalizedPayment[] = [];
      for (const entity of entities) {
        const payment = normalizeCashfreePayment(orderId, entity);
        if (!payment) throw new ProviderError("cashfree returned a payment we cannot read", false);
        payments.push(payment);
      }
      return payments;
    },
  };
}
