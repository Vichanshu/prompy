"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CHECKOUT_MESSAGES, isOrderStatusView, isPending, type OrderStatusViewData } from "@/lib/checkout/client";

const POLL_MS = 3000;
const GIVE_UP_AFTER_MS = 120_000;

/**
 * The page a buyer lands on after paying. Shows what the server says about the
 * order and keeps asking for a short while, because the payment provider's
 * confirmation can arrive a moment after the window closes. It never decides
 * anything itself.
 */
export function OrderStatus({ initial }: { initial: OrderStatusViewData }) {
  const [order, setOrder] = useState(initial);
  const [gaveUp, setGaveUp] = useState(false);

  useEffect(() => {
    if (order.unlocked || !isPending(order.status)) return;
    const started = Date.now();
    const timer = window.setInterval(async () => {
      if (Date.now() - started > GIVE_UP_AFTER_MS) {
        window.clearInterval(timer);
        setGaveUp(true);
        return;
      }
      try {
        const response = await fetch(`/api/me/checkout/${encodeURIComponent(order.orderId)}`, { cache: "no-store" });
        if (!response.ok) return;
        const next: unknown = await response.json();
        if (isOrderStatusView(next)) setOrder(next);
      } catch {
        // keep trying until the time is up
      }
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [order.orderId, order.status, order.unlocked]);

  if (order.unlocked) {
    return (
      <div role="status">
        <p>{CHECKOUT_MESSAGES.unlocked}</p>
        <Link href={`/prompt/${order.promptSlug}`} className="button button-dark">
          Open the prompt
        </Link>
      </div>
    );
  }
  if (isPending(order.status)) {
    return (
      <div role="status">
        <p>{gaveUp ? CHECKOUT_MESSAGES.slow : CHECKOUT_MESSAGES.waiting}</p>
        <Link href={`/checkout/${order.promptSlug}`} className="button button-outline">
          Back to checkout
        </Link>
      </div>
    );
  }
  if (order.status === "paid") {
    // Paid, but access was withdrawn (for example after a lost dispute).
    return (
      <div role="status">
        <p>{CHECKOUT_MESSAGES.paidLocked}</p>
      </div>
    );
  }
  return (
    <div role="status">
      <p>This order is closed and no payment was confirmed for it.</p>
      <Link href={`/checkout/${order.promptSlug}`} className="button button-dark">
        Try again
      </Link>
    </div>
  );
}
