"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { errorMessage } from "@/lib/checkout/client";
import { formatPrice } from "@/lib/config";
import { parseRupees } from "@/lib/wallet/topup";
import { payoutPolicy } from "@/lib/wallet/payout";

const UNKNOWN = "We could not confirm the request. Reload the page to check before trying again.";

/** Asks for an amount to withdraw. The server decides what is available. */
export function WithdrawForm({ availableMinor }: { availableMinor: number }) {
  const router = useRouter();
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (inFlight.current) return;
    const amountMinor = parseRupees(amount);
    if (amountMinor === null || amountMinor < payoutPolicy.minWithdrawalMinor || amountMinor > availableMinor) {
      setError(`Enter an amount between ${formatPrice(payoutPolicy.minWithdrawalMinor)} and ${formatPrice(availableMinor)}.`);
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/me/wallet/withdrawals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amountMinor }),
        cache: "no-store",
      });
      if (!response.ok) {
        setError(response.status >= 500 ? UNKNOWN : await errorMessage(response));
        return;
      }
      setAmount("");
      router.refresh();
    } catch {
      setError(UNKNOWN);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <form className="pay-box" onSubmit={submit} noValidate>
      <label htmlFor="withdraw-amount">Amount to withdraw (₹)</label>
      <input id="withdraw-amount" inputMode="decimal" autoComplete="off" value={amount} onChange={(event) => setAmount(event.target.value)} />
      <button type="submit" className="button button-dark" aria-busy={busy}>
        {busy ? "Sending…" : "Request withdrawal"}
      </button>
      <p className="pay-note">Staff check each request and pay it by hand.</p>
      <p role="alert" className="pay-error" hidden={!error}>
        {error}
      </p>
    </form>
  );
}
