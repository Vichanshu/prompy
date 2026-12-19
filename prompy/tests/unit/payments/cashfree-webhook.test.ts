import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cashfreeEventId, normalizeCashfreePayment, parseCashfreeWebhook } from "@/lib/payments/providers/cashfree/events";
import { verifyCashfreeSignature } from "@/lib/payments/providers/cashfree/signature";
import { WebhookRejectedError } from "@/lib/payments/types";
import { ORDER_ID, SECRET, disputeClosedBody, encode, paymentBody, sign } from "../../support/cashfree-fixtures";

const TS = "1785401067911";

describe("Cashfree signature", () => {
  const body = encode(paymentBody());
  const good = sign(SECRET, TS, body);
  const check = (over: Partial<Parameters<typeof verifyCashfreeSignature>[0]> = {}) =>
    verifyCashfreeSignature({ secret: SECRET, timestamp: TS, signature: good, rawBody: body, ...over });

  it("accepts the exact signed bytes", () => assert.equal(check(), true));

  it("refuses a changed body, even by one byte or by whitespace", () => {
    assert.equal(check({ rawBody: encode(paymentBody({ amount: 1 })) }), false);
    assert.equal(check({ rawBody: new TextEncoder().encode(new TextDecoder().decode(body) + " ") }), false);
    // Re-serialised JSON with the same meaning but different bytes must not verify.
    assert.equal(check({ rawBody: encode(JSON.stringify(JSON.parse(new TextDecoder().decode(body)), null, 1)) }), false);
  });

  it("refuses a wrong secret, wrong timestamp or a missing piece", () => {
    assert.equal(check({ secret: "another-secret" }), false);
    assert.equal(check({ timestamp: "1785401067912" }), false);
    assert.equal(check({ timestamp: null }), false);
    assert.equal(check({ signature: null }), false);
    assert.equal(check({ secret: "" }), false);
  });

  it("refuses junk signatures without throwing", () => {
    for (const junk of ["", "not base64!!", "AAAA", "A".repeat(200), good.slice(0, -4), good + "AAAA", good.replace(/./, "~")]) {
      assert.equal(check({ signature: junk }), false, junk.slice(0, 20));
    }
    for (const stamp of ["abc", "12 34", "1".repeat(30), "-1", "1.5", ""]) assert.equal(check({ timestamp: stamp }), false, stamp);
  });

  it("joins timestamp and body with no separator (as Cashfree's own SDK does)", () => {
    const withDot = sign(SECRET, `${TS}.`, body);
    assert.equal(check({ signature: withDot }), false);
  });
});

describe("Cashfree payment events", () => {
  it("maps a success to a captured payment in paise", () => {
    const result = parseCashfreeWebhook(encode(paymentBody()));
    assert.equal(result.eventType, "PAYMENT_SUCCESS");
    assert.deepEqual(result.event, {
      kind: "payment",
      payment: { orderId: ORDER_ID, providerPaymentId: "9876543210", outcome: "captured", amountMinor: 49900, currency: "INR", method: "upi", errorCode: null },
    });
  });

  it("accepts both spellings of the event name", () => {
    assert.equal(parseCashfreeWebhook(encode(paymentBody({ type: "PAYMENT_SUCCESS" }))).event.kind, "payment");
    assert.equal(parseCashfreeWebhook(encode(paymentBody({ type: "PAYMENT_SUCCESS_WEBHOOK" }))).event.kind, "payment");
  });

  it("accepts a payment id sent as a string", () => {
    const result = parseCashfreeWebhook(encode(paymentBody({ paymentId: "pay_ABC-123" })));
    assert.ok(result.event.kind === "payment" && result.event.payment.providerPaymentId === "pay_ABC-123");
  });

  it("maps a failure with a safe error code", () => {
    const result = parseCashfreeWebhook(encode(paymentBody({ type: "PAYMENT_FAILED_WEBHOOK", status: "FAILED" })));
    assert.ok(result.event.kind === "payment");
    assert.equal(result.event.payment.outcome, "failed");
    assert.equal(result.event.payment.errorCode, "TRANSACTION_DECLINED");
  });

  it("does not trust a success event whose payment status is not SUCCESS (or the reverse)", () => {
    assert.throws(() => parseCashfreeWebhook(encode(paymentBody({ status: "FAILED" }))), WebhookRejectedError);
    assert.throws(() => parseCashfreeWebhook(encode(paymentBody({ type: "PAYMENT_FAILED_WEBHOOK", status: "SUCCESS" }))), WebhookRejectedError);
    assert.throws(() => parseCashfreeWebhook(encode(paymentBody({ status: "PENDING" }))), WebhookRejectedError);
  });

  it("rejects amounts that are not clean, and malformed fields", () => {
    for (const amount of [0, -1, 499.005, "499" as unknown as number]) {
      assert.throws(() => parseCashfreeWebhook(encode(paymentBody({ amount }))), WebhookRejectedError, String(amount));
    }
    assert.throws(() => parseCashfreeWebhook(encode(paymentBody({ currency: "inr" }))), WebhookRejectedError);
    assert.throws(() => parseCashfreeWebhook(encode(paymentBody({ paymentId: { x: 1 } }))), WebhookRejectedError);
    assert.throws(() => parseCashfreeWebhook(encode(paymentBody({ paymentId: "has space" }))), WebhookRejectedError);
  });

  it("rejects bodies that are not the expected JSON", () => {
    for (const body of ["", "not json", "[]", "null", '"text"', "{}", '{"type":"PAYMENT_SUCCESS"}', '{"type":"payment_success","data":{}}']) {
      assert.throws(() => parseCashfreeWebhook(encode(body)), WebhookRejectedError, body);
    }
    assert.throws(() => parseCashfreeWebhook(new Uint8Array([0xff, 0xfe, 0x00])), WebhookRejectedError);
  });

  it("ignores payments for orders that are not ours instead of failing", () => {
    for (const orderId of ["order_34692745", "", "not-a-uuid"]) {
      const result = parseCashfreeWebhook(encode(paymentBody({ orderId })));
      assert.deepEqual(result.event, { kind: "ignored", reason: "foreign_order" }, orderId);
    }
  });

  it("ignores events we do not act on", () => {
    for (const type of ["PAYMENT_USER_DROPPED_WEBHOOK", "PAYMENT_CHARGES_WEBHOOK", "SOMETHING_NEW"]) {
      assert.equal(parseCashfreeWebhook(encode(paymentBody({ type }))).event.kind, "ignored", type);
    }
  });

  it("keeps no contact or card details in the stored summary", () => {
    const { summary } = parseCashfreeWebhook(encode(paymentBody()));
    const text = JSON.stringify(summary);
    for (const secret of ["buyer@example.com", "9999999999", "buyer@upi", "Buyer"]) assert.ok(!text.includes(secret), secret);
    assert.deepEqual(Object.keys(summary).sort(), ["amountMinor", "currency", "orderId", "outcome", "paymentId", "type"]);
  });

  it("derives the event id from the signed bytes, the same every time", () => {
    const body = encode(paymentBody());
    assert.equal(cashfreeEventId(body), cashfreeEventId(new Uint8Array(body)));
    assert.notEqual(cashfreeEventId(body), cashfreeEventId(encode(paymentBody({ paymentId: 1 }))));
    assert.match(cashfreeEventId(body), /^sha256:[0-9a-f]{64}$/);
  });
});

describe("Cashfree dispute events", () => {
  const parse = (status: string) => parseCashfreeWebhook(encode(disputeClosedBody(status))).event;

  it("revokes only when the merchant finally lost or accepted", () => {
    for (const status of ["CHARGEBACK_MERCHANT_LOST", "CHARGEBACK_MERCHANT_ACCEPTED", "ARBITRATION_MERCHANT_LOST", "DISPUTE_MERCHANT_ACCEPTED"]) {
      assert.deepEqual(parse(status), { kind: "dispute_lost", orderId: ORDER_ID, disputeId: "433475258", providerPaymentId: "885473311" }, status);
    }
  });

  it("never revokes for a win, an open dispute or an unclear outcome", () => {
    assert.deepEqual(parse("CHARGEBACK_MERCHANT_WON"), { kind: "ignored", reason: "dispute_won" });
    for (const status of ["CHARGEBACK_CREATED", "CHARGEBACK_INSUFFICIENT_EVIDENCE", "ARBITRATION_UNDER_REVIEW", "SOMETHING_NEW"]) {
      assert.deepEqual(parse(status), { kind: "ignored", reason: "dispute_unclassified", flag: true }, status);
    }
  });

  it("flags opened and updated disputes for staff", () => {
    for (const type of ["DISPUTE_CREATED", "DISPUTE_UPDATED"]) {
      const body = { ...disputeClosedBody("CHARGEBACK_CREATED"), type };
      assert.deepEqual(parseCashfreeWebhook(encode(body)).event, { kind: "ignored", reason: "dispute_open", flag: true });
    }
  });

  it("ignores a dispute for an order that is not ours and rejects a malformed one", () => {
    assert.deepEqual(parseCashfreeWebhook(encode(disputeClosedBody("CHARGEBACK_MERCHANT_LOST", "order_1"))).event, { kind: "ignored", reason: "foreign_order" });
    assert.throws(() => parseCashfreeWebhook(encode({ type: "DISPUTE_CLOSED", data: {} })), WebhookRejectedError);
  });
});

describe("Cashfree payments API entities", () => {
  const entity = (over: Record<string, unknown> = {}) => ({
    cf_payment_id: "5555", payment_status: "SUCCESS", payment_amount: 499, payment_currency: "INR", payment_group: "card", is_captured: true, ...over,
  });

  it("normalises success, failure and pending", () => {
    assert.equal(normalizeCashfreePayment(ORDER_ID, entity())?.outcome, "captured");
    assert.equal(normalizeCashfreePayment(ORDER_ID, entity({ payment_status: "FAILED" }))?.outcome, "failed");
    assert.equal(normalizeCashfreePayment(ORDER_ID, entity({ payment_status: "PENDING" }))?.outcome, "pending");
    assert.equal(normalizeCashfreePayment(ORDER_ID, entity({ payment_status: "USER_DROPPED" }))?.outcome, "pending");
  });

  it("treats a success that is not captured as pending", () => {
    assert.equal(normalizeCashfreePayment(ORDER_ID, entity({ is_captured: false }))?.outcome, "pending");
  });

  it("returns null for entities it cannot read safely", () => {
    for (const bad of [null, "x", [], entity({ payment_amount: 1.005 }), entity({ payment_currency: "rupees" }), entity({ cf_payment_id: {} })]) {
      assert.equal(normalizeCashfreePayment(ORDER_ID, bad), null);
    }
  });
});
