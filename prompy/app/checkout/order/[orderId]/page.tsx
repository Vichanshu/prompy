import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { OrderStatus } from "@/components/checkout/order-status";
import { requireSession } from "@/lib/auth/session";
import { HttpError } from "@/lib/server/http-error";
import { confirmOrder, getOrderStatus, type OrderStatusView } from "@/lib/server/payments/confirm";

export const metadata: Metadata = { title: "Your purchase", robots: { index: false } };

type Props = { params: Promise<{ orderId: string }> };

/**
 * Where the payment provider (or our own payment window) sends the buyer
 * afterwards. Nothing in the URL or the query string is trusted: the server
 * asks the provider what was paid for this buyer's own order, and shows what
 * the database says. Someone else's order id is a 404.
 */
export default async function OrderPage({ params }: Props) {
  const { orderId } = await params;
  await connection();
  const session = await requireSession(`/checkout/order/${orderId}`);

  let order: OrderStatusView;
  let confirmRateLimited = false;
  try {
    order = await getOrderStatus(session.user.id, orderId);
    if (!order.unlocked && order.status !== "paid" && order.status !== "failed") {
      // Ask the provider now, also for a closed order: it may have been paid after we closed it. If it cannot answer, the page keeps polling.
      try {
        order = await confirmOrder(session.user.id, orderId);
      } catch (error) {
        if (error instanceof HttpError && error.status === 404) throw error;
        confirmRateLimited = error instanceof HttpError && error.status === 429;
      }
    }
  } catch (error) {
    if (error instanceof HttpError && error.status === 404) notFound();
    throw error;
  }
  if (order.unlocked) redirect(`/prompt/${order.promptSlug}`);

  return (
    <main className="site-shell standard-page checkout-page">
      <span className="eyebrow">YOUR PURCHASE</span>
      <h1>
        Checking your payment<em>.</em>
      </h1>
      <OrderStatus key={orderId} initial={order} confirmRateLimited={confirmRateLimited} />
    </main>
  );
}
