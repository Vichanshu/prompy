import { createHash } from "node:crypto";
import { WebhookRejectedError, type NormalizedEvent, type NormalizedPayment, type VerifiedWebhook } from "../../types";
import { rupeesToMinor } from "./money";

/**
 * Turns a signature-verified Cashfree webhook body into our own event types.
 * Strict: a field of the wrong type rejects the event ("malformed") instead of
 * being coerced, and only ids, status, amount and currency are kept in the
 * stored summary (never a buyer's phone, email, card or UPI id). Pure.
 *
 * Cashfree's docs name the payment events both "PAYMENT_SUCCESS" and
 * "PAYMENT_SUCCESS_WEBHOOK"; both are accepted.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAYMENT_ID = /^[A-Za-z0-9_-]{1,64}$/;
const SAFE_CODE = /^[A-Za-z0-9_.-]{1,60}$/;
const SAFE_METHOD = /^[a-z0-9_]{1,30}$/;

type Json = Record<string, unknown>;
const isRecord = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const malformed = () => new WebhookRejectedError("malformed");

function parseJson(rawBody: Uint8Array): Json {
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(rawBody));
  } catch {
    throw malformed();
  }
  if (!isRecord(parsed)) throw malformed();
  return parsed;
}

/** SHA-256 of the signed bytes: the same delivery always hashes the same. Not taken from an unsigned header. */
export const cashfreeEventId = (rawBody: Uint8Array) => `sha256:${createHash("sha256").update(rawBody).digest("hex")}`;

const eventTypeOf = (root: Json) => {
  if (typeof root.type !== "string" || !/^[A-Z_]{3,60}$/.test(root.type)) throw malformed();
  return root.type.replace(/_WEBHOOK$/, "");
};

function paymentIdOf(value: unknown): string {
  const id = typeof value === "number" && Number.isSafeInteger(value) ? String(value) : value;
  if (typeof id !== "string" || !PAYMENT_ID.test(id)) throw malformed();
  return id;
}

function methodOf(payment: Json): string | null {
  const group = payment.payment_group;
  if (typeof group === "string" && SAFE_METHOD.test(group.toLowerCase())) return group.toLowerCase();
  if (isRecord(payment.payment_method)) {
    const key = Object.keys(payment.payment_method)[0];
    if (key && SAFE_METHOD.test(key)) return key;
  }
  return null;
}

function errorCodeOf(data: Json): string | null {
  const details = data.error_details;
  if (!isRecord(details)) return null;
  const code = details.error_code;
  return typeof code === "string" && SAFE_CODE.test(code) ? code : null;
}

/** The payment block of a payment event, or an ignorable event when the order is not one of ours. */
function readPayment(data: Json, outcome: "captured" | "failed"): NormalizedPayment | null {
  const order = data.order;
  const payment = data.payment;
  if (!isRecord(order) || !isRecord(payment)) throw malformed();
  if (typeof order.order_id !== "string" || !UUID.test(order.order_id)) return null;

  const amountMinor = rupeesToMinor(payment.payment_amount);
  if (amountMinor === null) throw malformed();
  const currency = payment.payment_currency;
  if (typeof currency !== "string" || !/^[A-Z]{3}$/.test(currency)) throw malformed();
  // A success event whose status is not SUCCESS (or a failed one that is not FAILED) is not trusted.
  if (payment.payment_status !== (outcome === "captured" ? "SUCCESS" : "FAILED")) throw malformed();

  return {
    orderId: order.order_id.toLowerCase(),
    providerPaymentId: paymentIdOf(payment.cf_payment_id),
    outcome,
    amountMinor,
    currency,
    method: methodOf(payment),
    errorCode: outcome === "failed" ? errorCodeOf(data) : null,
  };
}

/** Statuses that mean the merchant finally lost or gave up the dispute. Anything unlisted never revokes access. */
const LOST_DISPUTE_STATUS = /_MERCHANT_(LOST|ACCEPTED)$/;
const WON_DISPUTE_STATUS = /_MERCHANT_WON$/;

function readDisputeClosed(data: Json): NormalizedEvent {
  const dispute = data.dispute;
  const orderDetails = data.order_details;
  if (!isRecord(dispute) || !isRecord(orderDetails)) throw malformed();
  const status = dispute.dispute_status;
  if (typeof status !== "string" || !/^[A-Z_]{3,60}$/.test(status)) throw malformed();
  const orderId = orderDetails.order_id;
  if (typeof orderId !== "string" || !UUID.test(orderId)) return { kind: "ignored", reason: "foreign_order" };

  if (WON_DISPUTE_STATUS.test(status)) return { kind: "ignored", reason: "dispute_won" };
  if (LOST_DISPUTE_STATUS.test(status)) {
    const id = dispute.dispute_id;
    const disputeId = typeof id === "number" && Number.isSafeInteger(id) ? String(id) : id;
    if (typeof disputeId !== "string" || !PAYMENT_ID.test(disputeId)) throw malformed();
    const paid = orderDetails.cf_payment_id;
    const providerPaymentId = paid === undefined || paid === null ? null : paymentIdOf(paid);
    return { kind: "dispute_lost", orderId: orderId.toLowerCase(), disputeId, providerPaymentId };
  }
  // For example an insufficient-evidence outcome: not clearly a loss, so staff decide.
  return { kind: "ignored", reason: "dispute_unclassified", flag: true };
}

function summaryOf(eventType: string, event: NormalizedEvent): VerifiedWebhook["summary"] {
  if (event.kind === "payment") {
    return {
      type: eventType,
      orderId: event.payment.orderId,
      paymentId: event.payment.providerPaymentId,
      outcome: event.payment.outcome,
      amountMinor: event.payment.amountMinor,
      currency: event.payment.currency,
    };
  }
  if (event.kind === "dispute_lost") return { type: eventType, orderId: event.orderId, disputeId: event.disputeId };
  return { type: eventType, reason: event.reason };
}

/** Parses an already signature-verified body. Throws WebhookRejectedError("malformed"). */
export function parseCashfreeWebhook(rawBody: Uint8Array): VerifiedWebhook {
  const root = parseJson(rawBody);
  const eventType = eventTypeOf(root);
  const data = root.data;
  if (!isRecord(data)) throw malformed();

  let event: NormalizedEvent;
  switch (eventType) {
    case "PAYMENT_SUCCESS": {
      const payment = readPayment(data, "captured");
      event = payment ? { kind: "payment", payment } : { kind: "ignored", reason: "foreign_order" };
      break;
    }
    case "PAYMENT_FAILED": {
      const payment = readPayment(data, "failed");
      event = payment ? { kind: "payment", payment } : { kind: "ignored", reason: "foreign_order" };
      break;
    }
    case "DISPUTE_CLOSED":
      event = readDisputeClosed(data);
      break;
    case "DISPUTE_CREATED":
    case "DISPUTE_UPDATED":
      event = { kind: "ignored", reason: "dispute_open", flag: true };
      break;
    default:
      event = { kind: "ignored", reason: "unhandled_event" };
  }
  return { eventId: cashfreeEventId(rawBody), eventType, event, summary: summaryOf(eventType, event) };
}

/** One payment from Cashfree's "payments of an order" API (SDK PaymentEntity), as our type. */
export function normalizeCashfreePayment(orderId: string, entity: unknown): NormalizedPayment | null {
  if (!isRecord(entity)) return null;
  const status = entity.payment_status;
  // A success that is not captured yet (authorised only) is still pending.
  const outcome = status === "SUCCESS" && entity.is_captured !== false ? "captured" : status === "FAILED" ? "failed" : "pending";
  const amountMinor = rupeesToMinor(entity.payment_amount);
  const currency = entity.payment_currency;
  if (amountMinor === null || typeof currency !== "string" || !/^[A-Z]{3}$/.test(currency)) return null;
  let providerPaymentId: string;
  try {
    providerPaymentId = paymentIdOf(entity.cf_payment_id);
  } catch {
    return null;
  }
  const group = typeof entity.payment_group === "string" ? entity.payment_group.toLowerCase() : null;
  return {
    orderId,
    providerPaymentId,
    outcome,
    amountMinor,
    currency,
    method: group && SAFE_METHOD.test(group) ? group : null,
    errorCode: null,
  };
}
