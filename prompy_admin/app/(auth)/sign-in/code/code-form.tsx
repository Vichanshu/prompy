"use client";

import { useActionState } from "react";

import type { FormState } from "@/lib/auth/form-state";
import { resendCodeAction, verifyCodeAction } from "../actions";

export function CodeForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(verifyCodeAction, {});
  const [resent, resend, resending] = useActionState<FormState, FormData>(resendCodeAction, {});
  return (
    <>
      <form action={action} className="form" noValidate>
        <input type="hidden" name="next" value={next} />
        <label className="field">
          <span>6-digit code</span>
          <input
            type="text"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]*"
            maxLength={12}
            required
            autoFocus
            className="code-input"
          />
        </label>
        {state.error ? (
          <p role="alert" className="form-error">
            {state.error}
          </p>
        ) : null}
        <button type="submit" className="button" disabled={pending}>
          {pending ? "Checking…" : "Sign in"}
        </button>
      </form>
      <form action={resend} className="form-inline">
        <button type="submit" className="link-button" disabled={resending}>
          Send me a new code
        </button>
        {resent.message ? <span className="form-notice">{resent.message}</span> : null}
        {resent.error ? (
          <span role="alert" className="form-error">
            {resent.error}
          </span>
        ) : null}
      </form>
    </>
  );
}
