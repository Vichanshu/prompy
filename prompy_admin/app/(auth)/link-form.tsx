"use client";

import { useActionState } from "react";

import type { FormState } from "@/lib/auth/form-state";

/** Choose-a-password form shared by the invite and the reset pages. */
export function PasswordForm({
  token,
  email,
  action,
  button,
}: {
  token: string;
  email: string;
  action: (state: FormState, data: FormData) => Promise<FormState>;
  button: string;
}) {
  const [state, run, pending] = useActionState<FormState, FormData>(action, {});
  return (
    <form action={run} className="form" noValidate>
      <input type="hidden" name="token" value={token} />
      {/* Lets password managers file the new password under the right login. */}
      <input type="email" name="username" value={email} autoComplete="username" readOnly hidden />
      <label className="field">
        <span>New password</span>
        <input type="password" name="password" autoComplete="new-password" required minLength={12} maxLength={128} />
      </label>
      <label className="field">
        <span>Repeat it</span>
        <input type="password" name="confirm" autoComplete="new-password" required minLength={12} maxLength={128} />
      </label>
      {state.error ? (
        <p role="alert" className="form-error">
          {state.error}
        </p>
      ) : null}
      <button type="submit" className="button" disabled={pending}>
        {pending ? "Saving…" : button}
      </button>
    </form>
  );
}
