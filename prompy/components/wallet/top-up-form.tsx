"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { launcherFor } from "@/components/checkout/launchers";
import { CHECKOUT_MESSAGES, errorMessage, type CheckoutSessionView } from "@/lib/checkout/client";
import { isTopUpAmount, parseRupees, topUpPolicy } from "@/lib/wallet/topup";

const RANGE = `Enter an amount between ₹${topUpPolicy.minMinor / 100} and ₹${topUpPolicy.maxMinor / 100}.`;

/** Asks for an amount and opens the payment window. The balance comes from the server only. */
export function TopUpForm() {
  const router = useRouter();
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (inFlight.current) return;
    const amountMinor = parseRupees(amount);
    if (!isTopUpAmount(amountMinor)) {
      setError(RANGE);
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/me/wallet/topups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amountMinor }),
        cache: "no-store",
      });
      if (!response.ok) {
        setError(await errorMessage(response));
        return;
      }
      const started = (await response.json()) as { topUpId: string; checkout: CheckoutSessionView };
      const launch = launcherFor(started.checkout.provider);
      if (!launch) {
        setError(CHECKOUT_MESSAGES.generic);
        return;
      }
      await launch(started.checkout);
      router.push(`/wallet/topup/${encodeURIComponent(started.topUpId)}`);
    } catch {
      setError(navigator.onLine ? CHECKOUT_MESSAGES.generic : CHECKOUT_MESSAGES.offline);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <form className="pay-box" onSubmit={submit}>
      <label htmlFor="topup-amount">Amount to add (₹)</label>
      <input
        id="topup-amount"
        inputMode="decimal"
        autoComplete="off"
        value={amount}
        onChange={(event) => setAmount(event.target.value)}
        placeholder="500"
      />
      <button type="submit" className="button button-dark" aria-busy={busy}>
        {busy ? "Opening payment…" : "Add money"}
      </button>
      <p className="pay-note">Money you add can be spent on Prompy. It cannot be withdrawn or refunded.</p>
      <p role="alert" className="pay-error" hidden={!error}>
        {error}
      </p>
    </form>
  );
}
