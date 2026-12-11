"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { ArrowRight, ShieldCheck } from "lucide-react";
import { useDemo } from "@/components/providers/demo-provider";
import { authClient } from "@/lib/auth-client";

export function AuthPanel({ next }: { next?: string }) {
  const router = useRouter();
  const { ready, signedIn } = useDemo();
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [forgotPassword, setForgotPassword] = useState(false);
  const [verificationSent, setVerificationSent] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const destination =
    next?.startsWith("/") && !next.startsWith("//") && !next.includes("\\")
      ? next
      : "/library";

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPending(true);
    setError("");
    setMessage("");

    try {
      if (forgotPassword) {
        const result = await authClient.requestPasswordReset({
          email,
          redirectTo: `${window.location.origin}/reset-password`,
        });
        if (result.error) {
          setError(result.error.message ?? "Could not request a password reset.");
        } else {
          setMessage(
            "If an account exists for that email, a password reset link is on its way.",
          );
        }
        return;
      }

      if (mode === "sign-up") {
        const result = await authClient.signUp.email({
          name,
          email,
          password,
          callbackURL: destination,
        });
        if (result.error) {
          setError(result.error.message ?? "Could not create your account.");
        } else {
          setVerificationSent(true);
          setMessage("Check your inbox to verify your email before signing in.");
        }
        return;
      }

      const result = await authClient.signIn.email({
        email,
        password,
        callbackURL: destination,
      });
      if (result.error) {
        setError(result.error.message ?? "Could not sign in.");
        if (result.error.code === "EMAIL_NOT_VERIFIED") {
          setVerificationSent(true);
        }
      } else {
        router.push(destination);
        router.refresh();
      }
    } catch {
      setError("Authentication is temporarily unavailable. Please try again.");
    } finally {
      setPending(false);
    }
  };

  const resendVerification = async () => {
    setPending(true);
    setError("");
    setMessage("");
    try {
      const result = await authClient.sendVerificationEmail({
        email,
        callbackURL: destination,
      });
      if (result.error) {
        setError(result.error.message ?? "Could not send a verification email.");
      } else {
        setMessage("If that account is unverified, a new link is on its way.");
      }
    } catch {
      setError("Could not send a verification email. Please try again.");
    } finally {
      setPending(false);
    }
  };

  const signInWithGoogle = async () => {
    setPending(true);
    setError("");
    try {
      const result = await authClient.signIn.social({
        provider: "google",
        callbackURL: destination,
      });
      if (result.error) {
        setError(result.error.message ?? "Google sign-in is unavailable.");
      }
    } catch {
      setError("Google sign-in is temporarily unavailable. Please try again.");
    } finally {
      setPending(false);
    }
  };

  return (
    <main className="site-shell standard-page auth-page">
      <div className="auth-card">
        <span className="eyebrow">YOUR PROMPY SPACE / ACCOUNT</span>
        <h1>
          {signedIn
            ? "Your Prompy space is ready"
            : forgotPassword
              ? "Reset your password"
              : mode === "sign-up"
                ? "Create your account"
                : "Step into your space"}
          <em>.</em>
        </h1>
        <p>
          Sign in to manage your Prompy account. Saved prompts and drafts in
          this prototype remain in your browser.
        </p>
        <div className="notice-panel">
          <ShieldCheck size={24} />
          <div>
            <h2>Account security</h2>
            <p>
              Prompy uses Better Auth for account credentials and sessions.
              Do not save confidential prompt content in this frontend
              prototype.
            </p>
          </div>
        </div>
        {!ready ? (
          <p>Checking your account…</p>
        ) : signedIn ? (
          <Link href={destination} className="button button-dark">
            Continue <ArrowRight size={16} />
          </Link>
        ) : (
          <>
            <form className="editor-form" onSubmit={submit}>
              {mode === "sign-up" && !forgotPassword && (
                <label>
                  Name
                  <input
                    autoComplete="name"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    required
                  />
                </label>
              )}
              <label>
                Email
                <input
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  required
                />
              </label>
              {!forgotPassword && (
                <label>
                  Password
                  <input
                    type="password"
                    autoComplete={
                      mode === "sign-up" ? "new-password" : "current-password"
                    }
                    minLength={mode === "sign-up" ? 12 : undefined}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    required
                  />
                </label>
              )}
              <button
                type="submit"
                className="button button-dark"
                disabled={pending}
              >
                {pending
                  ? "Please wait…"
                  : forgotPassword
                    ? "Send reset link"
                    : mode === "sign-up"
                      ? "Create account"
                      : "Sign in"}
                <ArrowRight size={16} />
              </button>
            </form>
            {!forgotPassword && (
              <>
                <button
                  type="button"
                  className="button button-outline"
                  onClick={signInWithGoogle}
                  disabled={pending}
                >
                  Continue with Google
                </button>
                {mode === "sign-in" && (
                  <button
                    type="button"
                    className="text-link"
                    onClick={() => {
                      setForgotPassword(true);
                      setError("");
                      setMessage("");
                    }}
                  >
                    Forgot password?
                  </button>
                )}
                {verificationSent && mode === "sign-in" && (
                  <button
                    type="button"
                    className="text-link"
                    onClick={resendVerification}
                    disabled={pending || !email}
                  >
                    Resend verification email
                  </button>
                )}
                <button
                  type="button"
                  className="text-link"
                  onClick={() => {
                    setMode(mode === "sign-in" ? "sign-up" : "sign-in");
                    setError("");
                    setMessage("");
                  }}
                >
                  {mode === "sign-in"
                    ? "Create an account"
                    : "Already have an account? Sign in"}
                </button>
              </>
            )}
            {forgotPassword && (
              <button
                type="button"
                className="text-link"
                onClick={() => {
                  setForgotPassword(false);
                  setError("");
                  setMessage("");
                }}
              >
                Back to sign in
              </button>
            )}
          </>
        )}
        {message && (
          <p role="status" className="success-text">
            {message}
          </p>
        )}
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <Link href="/explore" className="text-link">
          Continue browsing publicly
        </Link>
      </div>
    </main>
  );
}
