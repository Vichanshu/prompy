"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { authClient } from "@/lib/auth-client";

export function ResetPasswordPanel({ token }: { token?: string }) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");

    if (!token) {
      setError("This password reset link is invalid or has expired.");
      return;
    }
    if (password !== confirmPassword) {
      setError("The passwords do not match.");
      return;
    }

    setPending(true);
    try {
      const result = await authClient.resetPassword({
        newPassword: password,
        token,
      });
      if (result.error) {
        setError(result.error.message ?? "Could not reset your password.");
      } else {
        router.replace("/auth");
      }
    } catch {
      setError("Could not reset your password. Request a new link and try again.");
    } finally {
      setPending(false);
    }
  };

  return (
    <main className="site-shell standard-page auth-page">
      <div className="auth-card">
        <span className="eyebrow">YOUR PROMPY SPACE / ACCOUNT</span>
        <h1>
          Choose a new password<em>.</em>
        </h1>
        <form className="editor-form" onSubmit={submit}>
          <label>
            New password
            <input
              type="password"
              autoComplete="new-password"
              minLength={12}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </label>
          <label>
            Confirm password
            <input
              type="password"
              autoComplete="new-password"
              minLength={12}
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              required
            />
          </label>
          <button
            type="submit"
            className="button button-dark"
            disabled={pending || !token}
          >
            {pending ? "Updating…" : "Update password"}
          </button>
        </form>
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <Link href="/auth" className="text-link">
          Return to sign in
        </Link>
      </div>
    </main>
  );
}
