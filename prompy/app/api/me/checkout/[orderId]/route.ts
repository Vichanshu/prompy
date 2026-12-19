import { privateJson, withAuth } from "@/lib/server/api";
import { getOrderStatus } from "@/lib/server/payments/confirm";

type Context = { params: Promise<{ orderId: string }> };

/** GET /api/me/checkout/<orderId>: the buyer's own order status. Anyone else's order is a 404. */
export const GET = withAuth<Context>(async ({ session, context }) => {
  const { orderId } = await context.params;
  return privateJson(await getOrderStatus(session.user.id, orderId));
});
