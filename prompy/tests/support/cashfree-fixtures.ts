import { createHmac } from "node:crypto";

// Sample Cashfree webhook bodies and signing for tests only. The shapes follow
// Cashfree's published payloads (docs: webhook payloads and signatures).

export const SECRET = "test-client-secret-for-unit-tests-only";
export const ORDER_ID = "0192a3b4-c5d6-7e8f-9a0b-1c2d3e4f5a6b";

export const encode = (value: unknown) => new TextEncoder().encode(typeof value === "string" ? value : JSON.stringify(value));

export const sign = (secret: string, timestamp: string, body: Uint8Array) =>
  createHmac("sha256", secret).update(timestamp, "utf8").update(body).digest("base64");

export function paymentBody(over: { type?: string; status?: string; amount?: number; currency?: string; orderId?: string; paymentId?: unknown } = {}) {
  return {
    data: {
      order: { order_id: over.orderId ?? ORDER_ID, order_amount: over.amount ?? 499.0, order_currency: over.currency ?? "INR", order_tags: null },
      payment: {
        cf_payment_id: over.paymentId ?? 9876543210,
        payment_status: over.status ?? "SUCCESS",
        payment_amount: over.amount ?? 499.0,
        payment_currency: over.currency ?? "INR",
        payment_message: "Transaction successful",
        payment_time: "2026-12-16T14:00:00+05:30",
        bank_reference: "REF123",
        payment_group: "upi",
        payment_method: { upi: { channel: "collect", upi_id: "buyer@upi" } },
      },
      customer_details: { customer_name: "Buyer", customer_id: "u1", customer_email: "buyer@example.com", customer_phone: "9999999999" },
      error_details: { error_code: "TRANSACTION_DECLINED", error_description: "declined" },
    },
    event_time: "2026-12-16T14:00:02+05:30",
    type: over.type ?? "PAYMENT_SUCCESS_WEBHOOK",
  };
}

export function disputeClosedBody(status: string, orderId = ORDER_ID) {
  return {
    data: {
      dispute: { dispute_id: 433475258, dispute_type: "CHARGEBACK", dispute_status: status, dispute_amount: 499.0 },
      order_details: { order_id: orderId, order_amount: 499.0, order_currency: "INR", cf_payment_id: 885473311, payment_amount: 499.0, payment_currency: "INR" },
      customer_details: { name: "Buyer", phone: "9999999999", email: "buyer@example.com" },
    },
    event_time: "2026-12-16T14:00:02+05:30",
    type: "DISPUTE_CLOSED",
  };
}
