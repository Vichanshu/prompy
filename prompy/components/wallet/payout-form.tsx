"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { errorMessage } from "@/lib/checkout/client";
import { checkPayoutDetails } from "@/lib/wallet/payout";

const FAILED = "Your details were not confirmed as saved. Reload the page to check.";
const EMPTY = { holderName: "", phone: "", accountNumber: "", confirmAccount: "", ifsc: "", upiId: "" };

/** Takes payout details. Nothing already saved is ever sent back to the browser in full. */
export function PayoutForm({ saved }: { saved: string | null }) {
  const router = useRouter();
  const [editing, setEditing] = useState(!saved);
  const [method, setMethod] = useState<"bank" | "upi">("bank");
  const [values, setValues] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);

  const field = (name: keyof typeof EMPTY, label: string, inputMode: "text" | "numeric" | "tel" = "text") => (
    <>
      <label htmlFor={`payout-${name}`}>{label}</label>
      <input
        id={`payout-${name}`}
        inputMode={inputMode}
        autoComplete="off"
        value={values[name]}
        required
        onChange={(event) => {
          setError("");
          setValues((current) => ({ ...current, [name]: event.target.value }));
        }}
      />
    </>
  );

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (inFlight.current) return;
    const checked = checkPayoutDetails({ ...values, method });
    if (!checked.ok) {
      setError(checked.message);
      return;
    }
    if (method === "bank" && values.accountNumber.replace(/\s/g, "") !== values.confirmAccount.replace(/\s/g, "")) {
      setError("The two account numbers do not match.");
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/me/wallet/payout-details", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(checked.details),
        cache: "no-store",
      });
      if (!response.ok) {
        setError(response.status >= 500 ? FAILED : await errorMessage(response));
        return;
      }
      setValues(EMPTY);
      setEditing(false);
      router.refresh();
    } catch {
      setError(FAILED);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  if (!editing) {
    return (
      <div className="pay-box">
        <p>Paid to: {saved}</p>
        <button type="button" className="button" onClick={() => setEditing(true)}>
          Change details
        </button>
      </div>
    );
  }

  return (
    <form className="pay-box" onSubmit={submit} noValidate>
      <fieldset className="editor-fieldset" disabled={busy}>
      <div role="radiogroup" aria-label="Payout method">
        {(["bank", "upi"] as const).map((choice) => (
          <label key={choice}>
            <input type="radio" name="payout-method" checked={method === choice} onChange={() => {
              setError("");
              setMethod(choice);
            }} />{" "}
            {choice === "bank" ? "Bank account" : "UPI"}
          </label>
        ))}
      </div>
      {field("holderName", "Account holder name")}
      {field("phone", "Mobile number", "tel")}
      {method === "bank" ? (
        <>
          {field("accountNumber", "Account number", "numeric")}
          {field("confirmAccount", "Account number again", "numeric")}
          {field("ifsc", "IFSC code")}
        </>
      ) : (
        field("upiId", "UPI ID")
      )}
      </fieldset>
      <button type="submit" className="button button-dark" aria-busy={busy}>
        {busy ? "Saving…" : "Save payout details"}
      </button>
      <p className="pay-note">Stored encrypted and used only to pay you. Prompy staff check them before the first payment.</p>
      <p role="alert" className="pay-error" hidden={!error}>
        {error}
      </p>
    </form>
  );
}
