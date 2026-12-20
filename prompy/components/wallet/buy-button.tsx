"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CHECKOUT_MESSAGES, errorMessage } from "@/lib/checkout/client";

type Props = { promptId: string; priceMinor: number; priceLabel: string; promptSlug: string };

/** Buys with the wallet balance. The server checks the price and the balance. */
export function BuyButton({ promptId, priceMinor, priceLabel, promptSlug }: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);

  async function buy() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/me/wallet/purchases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ promptId, priceMinor }),
        cache: "no-store",
      });
      if (!response.ok) {
        // A server failure may come after the purchase was saved, so it cannot say nothing was charged.
        setError(response.status >= 500 ? CHECKOUT_MESSAGES.unknownResult : await errorMessage(response));
        return;
      }
      router.replace(`/prompt/${encodeURIComponent(promptSlug)}`);
      router.refresh();
    } catch {
      setError(CHECKOUT_MESSAGES.unknownResult);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="pay-box">
      <button type="button" className="button button-dark" onClick={buy} aria-busy={busy}>
        {busy ? "Buying…" : `Buy for ${priceLabel} from your wallet`}
      </button>
      <p className="pay-note">Purchases are final: Prompy does not offer refunds.</p>
      <p role="alert" className="pay-error" hidden={!error}>
        {error}
      </p>
    </div>
  );
}
