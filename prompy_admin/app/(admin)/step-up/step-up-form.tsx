"use client";

import { useActionState } from "react";

import type { FormState } from "@/lib/auth/form-state";
import { confirmStepUpAction, sendStepUpAction } from "./actions";

export function StepUpForm({ next }: { next: string }) {
  const [sent, send, sending] = useActionState<FormState, FormData>(sendStepUpAction, {});
  const [state, confirm, confirming] = useActionState<FormState, FormData>(confirmStepUpAction, {});
  const codeSent = sent.sent || state.sent;
  return (
    <div className="stack">
      <form action={send} className="form-inline">
        <button type="submit" className="button" disabled={sending}>
          {codeSent ? "Send another code" : "Email me a code"}
        </button>
        {sent.message ? <span className="form-notice">{sent.message}</span> : null}
        {sent.error ? (
          <span role="alert" className="form-error">
            {sent.error}
          </span>
        ) : null}
      </form>
      {codeSent ? (
        <form action={confirm} className="form" noValidate>
          <input type="hidden" name="next" value={next} />
          <label className="field">
            <span>6-digit code</span>
            <input type="text" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" maxLength={12} required autoFocus className="code-input" />
          </label>
          {state.error ? (
            <p role="alert" className="form-error">
              {state.error}
            </p>
          ) : null}
          <button type="submit" className="button" disabled={confirming}>
            {confirming ? "Checking…" : "Confirm"}
          </button>
        </form>
      ) : null}
    </div>
  );
}
