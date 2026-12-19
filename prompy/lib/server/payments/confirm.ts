import "server-only";
import { db } from "@/lib/db";
import { paymentPolicy } from "@/lib/payments/policy";
import { getProviderByName } from "@/lib/payments/registry";
import { ProviderError } from "@/lib/payments/types";
import { HttpError } from "../http-error";
import { logServerError } from "../log";
import { addToWindow } from "../rate-limit";
import { recordPayment } from "./record";
import { PAYMENT_TX } from "./transaction";

/**
 * What the buyer's checkout page asks after the payment window closes, and
 * while it waits for the webhook. Both are about the buyer's own order only
 * (anyone else's order id is a 404). Neither trusts the browser: confirm asks
 * the payment provider itself, with our credentials, what was paid.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type OrderStatusView = {
  orderId: string;
  status: "created" | "attempted" | "paid" | "failed" | "cancelled" | "expired";
  /** The buyer now holds access to the prompt. */
  unlocked: boolean;
  promptSlug: string;
};

async function ownOrder(buyerId: string, orderId: unknown) {
  if (typeof orderId !== "string" || !UUID.test(orderId)) throw new HttpError(404, "Order not found.");
  const order = await db.purchaseOrder.findFirst({
    where: { id: orderId, buyerId },
    select: { id: true, status: true, provider: true, promptId: true, prompt: { select: { slug: true } } },
  });
  if (!order) throw new HttpError(404, "Order not found.");
  return order;
}

export async function getOrderStatus(buyerId: string, orderId: unknown): Promise<OrderStatusView> {
  const order = await ownOrder(buyerId, orderId);
  // Access may come from another of the buyer's orders for this prompt (a replacement paid first).
  const access = await db.entitlement.findFirst({
    where: { buyerId, promptId: order.promptId, status: "active" },
    select: { id: true },
  });
  return {
    orderId: order.id,
    status: order.status,
    unlocked: access !== null,
    promptSlug: order.prompt.slug,
  };
}

/** Asks the provider what was paid for this order and records it through the same path as the webhook. */
export async function confirmOrder(buyerId: string, orderId: unknown): Promise<OrderStatusView> {
  const order = await ownOrder(buyerId, orderId);
  if (order.status === "paid") return getOrderStatus(buyerId, order.id);

  if ((await addToWindow(`checkout:confirm:${buyerId}`, 60)) > paymentPolicy.limits.confirmPerMinute) {
    throw new HttpError(429, "Too many checks. Wait a moment.");
  }
  const provider = getProviderByName(order.provider);
  if (!provider) throw new HttpError(503, "Payments are not available right now.");

  try {
    const payments = await provider.listOrderPayments(order.id);
    for (const payment of payments) {
      if (payment.outcome !== "captured") continue;
      const recorded = await db.$transaction((tx) => recordPayment(tx, provider.id, payment), PAYMENT_TX);
      if (recorded.outcome === "refused") logServerError("payment confirm refused", new Error(`payment_${recorded.code}`));
    }
  } catch (error) {
    if (error instanceof HttpError) throw error;
    logServerError("payment confirm error", error);
    throw new HttpError(
      error instanceof ProviderError ? 502 : 500,
      "We could not check the payment right now. If you paid, the prompt unlocks as soon as the payment is confirmed.",
    );
  }
  return getOrderStatus(buyerId, order.id);
}
