/**
 * Browser-side helpers for the checkout page: the shapes the API returns and
 * plain messages for failures. Pure; no gateway names here.
 */

export type CheckoutSessionView = {
  provider: string;
  environment: "sandbox" | "production";
  token: string;
};

export type CheckoutStartView = {
  orderId: string;
  amountMinor: number;
  currency: string;
  checkout: CheckoutSessionView;
};

export type OrderStatusViewData = {
  orderId: string;
  status: "created" | "attempted" | "paid" | "failed" | "cancelled" | "expired";
  unlocked: boolean;
  promptSlug: string;
};

export const CHECKOUT_MESSAGES = {
  generic: "Something went wrong. Nothing was charged for this attempt. Try again.",
  offline: "You seem to be offline. Check your connection and try again.",
  waiting: "Waiting for the payment to be confirmed. This can take a minute.",
  closed: "The payment window was closed. If you paid, the prompt unlocks as soon as the payment is confirmed.",
  unlocked: "Payment confirmed. The prompt is unlocked.",
  paidLocked: "This order was paid, but access to the prompt is not available. Contact support if you think this is a mistake.",
  slow: "The payment has not been confirmed yet. If you paid, it will unlock automatically; you can leave this page.",
} as const;

/** The API's own message for a refused request (it is already plain text), or a generic one. */
export async function errorMessage(response: Response): Promise<string> {
  try {
    const body: unknown = await response.json();
    const message = (body as { error?: unknown } | null)?.error;
    if (typeof message === "string" && message.length > 0 && message.length < 300) return message;
  } catch {
    // not JSON
  }
  return CHECKOUT_MESSAGES.generic;
}

export function isOrderStatusView(value: unknown): value is OrderStatusViewData {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.orderId === "string" &&
    typeof v.status === "string" &&
    typeof v.unlocked === "boolean" &&
    typeof v.promptSlug === "string"
  );
}

/** Orders that can still turn into a purchase while we wait. */
export const isPending = (status: OrderStatusViewData["status"]) => status === "created" || status === "attempted";
