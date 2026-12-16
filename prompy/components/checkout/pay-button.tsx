"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CHECKOUT_MESSAGES, errorMessage, type CheckoutStartView } from "@/lib/checkout/client";
import { launcherFor } from "./launchers";

/**
 * Starts a purchase and opens the gateway's payment window. The browser only
 * sends the prompt id; the server answers with the order and the gateway's
 * session. When the window closes we send the buyer to the order page, which
 * asks the server what was actually paid. Nothing here unlocks anything.
 */
export function PayButton({ promptId, priceLabel }: { promptId: string; priceLabel: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);

  async function pay() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/me/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ promptId }),
        cache: "no-store",
      });
      if (!response.ok) {
        setError(await errorMessage(response));
        return;
      }
      const started = (await response.json()) as CheckoutStartView;
      const launch = launcherFor(started.checkout.provider);
      if (!launch) {
        setError(CHECKOUT_MESSAGES.generic);
        return;
      }
      await launch(started.checkout);
      router.push(`/checkout/order/${encodeURIComponent(started.orderId)}`);
    } catch {
      setError(navigator.onLine ? CHECKOUT_MESSAGES.generic : CHECKOUT_MESSAGES.offline);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="pay-box">
      <button type="button" className="button button-dark" onClick={pay} aria-busy={busy}>
        {busy ? "Opening payment…" : `Pay ${priceLabel}`}
      </button>
      <p className="pay-note">Purchases are final: Prompy does not offer refunds.</p>
      <p role="alert" className="pay-error" hidden={!error}>
        {error}
      </p>
    </div>
  );
}
