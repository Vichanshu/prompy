"use client";

import { useActionState } from "react";

import type { FormState } from "@/lib/auth/form-state";
import { forgotPasswordAction } from "./actions";

export function ForgotForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(forgotPasswordAction, {});
  return (
    <form action={action} className="form" noValidate>
      <label className="field">
        <span>Email</span>
        <input type="email" name="email" autoComplete="username" required maxLength={254} />
      </label>
      {state.error ? (
        <p role="alert" className="form-error">
          {state.error}
        </p>
      ) : null}
      {state.message ? <p className="form-notice">{state.message}</p> : null}
      <button type="submit" className="button" disabled={pending}>
        {pending ? "Sending…" : "Email me a link"}
      </button>
    </form>
  );
}
