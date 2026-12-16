import { privateJson, withAuth } from "@/lib/server/api";
import { confirmOrder } from "@/lib/server/payments/confirm";

type Context = { params: Promise<{ orderId: string }> };

/**
 * POST /api/me/checkout/<orderId>/confirm (no body)
 *
 * After the payment window closes the page calls this. The server asks the
 * payment provider what was paid for the buyer's own order and records it
 * through the same path as the webhook. The browser's own result is never trusted.
 */
export const POST = withAuth<Context>(async ({ session, context }) => {
  const { orderId } = await context.params;
  return privateJson(await confirmOrder(session.user.id, orderId));
});
