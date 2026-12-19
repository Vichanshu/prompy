"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { CHECKOUT_MESSAGES, isOrderStatusView, type OrderStatusViewData } from "@/lib/checkout/client";

const POLL_MS = 3000;
// Four checks per minute at most per page, leaving room under the per-buyer limit of 12.
const CONFIRM_MS = 15_000;
const COOLDOWN_MS = 60_000;
const GIVE_UP_AFTER_MS = 120_000;
const resolved = (order: OrderStatusViewData) => order.unlocked || order.status === "paid" || order.status === "failed";

export function OrderStatus({ initial, confirmRateLimited }: { initial: OrderStatusViewData; confirmRateLimited: boolean }) {
  const [order, setOrder] = useState(initial);
  const [gaveUp, setGaveUp] = useState(false);
  const { orderId } = order;
  const done = resolved(order);
  const nextConfirmAt = useRef(0);

  useEffect(() => {
    if (done || gaveUp) return;

    const controller = new AbortController();
    const { signal } = controller;
    const url = `/api/me/checkout/${encodeURIComponent(orderId)}`;
    let readTimer: number;
    let confirmTimer: number;
    let confirmDelay = CONFIRM_MS;
    const stop = () => {
      controller.abort();
      window.clearTimeout(readTimer);
      window.clearTimeout(confirmTimer);
    };

    async function check(confirm: boolean) {
      try {
        const response = await fetch(confirm ? `${url}/confirm` : url, {
          method: confirm ? "POST" : "GET", cache: "no-store", signal,
        });
        if (response.ok) {
          const next: unknown = await response.json();
          if (isOrderStatusView(next) && !signal.aborted) {
            setOrder((previous) => resolved(previous) ? previous : next);
            return response.status;
          }
        }
        return response.status;
      } catch {
        return 0;
      }
    }

    async function read() {
      await check(false);
      if (!signal.aborted) readTimer = window.setTimeout(read, POLL_MS);
    }
    async function confirm() {
      const status = await check(true);
      if (signal.aborted) return;
      confirmDelay = status === 429 ? COOLDOWN_MS : Math.min(COOLDOWN_MS, confirmDelay * 2);
      nextConfirmAt.current = Date.now() + confirmDelay;
      confirmTimer = window.setTimeout(confirm, confirmDelay);
    }

    readTimer = window.setTimeout(read, POLL_MS);
    confirmTimer = window.setTimeout(confirm, Math.max(nextConfirmAt.current - Date.now(), confirmRateLimited ? COOLDOWN_MS : CONFIRM_MS));
    const deadline = window.setTimeout(() => {
      stop();
      setGaveUp(true);
    }, GIVE_UP_AFTER_MS);
    return () => {
      stop();
      window.clearTimeout(deadline);
    };
  }, [orderId, done, gaveUp, confirmRateLimited]);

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
  if (!done) {
    return (
      <div role="status">
        <p>{gaveUp ? "The payment has not been confirmed yet. If you paid, you can check again." : CHECKOUT_MESSAGES.waiting}</p>
        {gaveUp ? (
          <button type="button" className="button button-dark" onClick={() => setGaveUp(false)}>
            Check payment again
          </button>
        ) : null}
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
