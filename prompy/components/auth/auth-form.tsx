"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowRight, MailCheck } from "lucide-react";
import { authClient } from "@/lib/auth/client";
import { safeRedirect } from "@/lib/auth/redirect";
import { isEmail, passwordProblem } from "@/lib/auth/validation";

export type AuthMode = "sign-in" | "register" | "forgot" | "reset";

type Props = {
  mode: AuthMode;
  /** Raw `next` value from the URL; validated before use. */
  next?: string;
  /** Reset token from the emailed link. */
  token?: string;
  googleEnabled: boolean;
  githubEnabled?: boolean;
};

const copy: Record<AuthMode, { title: string; lead: string; submit: string }> = {
  "sign-in": {
    title: "Welcome back",
    lead: "Sign in to star prompts, keep a private library and share your own.",
    submit: "Sign in",
  },
  register: {
    title: "Create your space",
    lead: "Free to join. Create an account to browse, copy and share prompts.",
    submit: "Create account",
  },
  forgot: {
    title: "Reset your password",
    lead: "Enter your email and we will send a link if an account exists.",
    submit: "Send reset link",
  },
  reset: {
    title: "Choose a new password",
    lead: "Pick a password you do not use anywhere else.",
    submit: "Save new password",
  },
};

const GENERIC = "Something went wrong. Please try again.";

type Failure = { status?: number; message?: string; code?: string };

function messageFor(error: Failure) {
  if (error.status === 429) return "Too many attempts. Wait a minute and try again.";
  if (error.code === "EMAIL_NOT_VERIFIED")
    return "Verify your email first. We just sent you a fresh link.";
  if (error.code === "INVALID_EMAIL_OR_PASSWORD")
    return "Email or password is incorrect.";
  if (error.code === "BANNED_USER") return error.message ?? GENERIC;
  if (error.code === "INVALID_TOKEN")
    return "This reset link is invalid or has expired. Request a new one.";
  return error.status && error.status < 500 && error.message ? error.message : GENERIC;
}

export function AuthForm({ mode, next, token, googleEnabled, githubEnabled = false }: Props) {
  const router = useRouter();
  const destination = safeRedirect(next);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [done, setDone] = useState<"" | "verify" | "reset-sent" | "reset-done">("");
  const text = copy[mode];
  const q = next ? `?next=${encodeURIComponent(destination)}` : "";

  const validate = () => {
    const problems: Record<string, string> = {};
    if (mode === "register" && !name.trim()) problems.name = "Enter your name.";
    if (mode !== "reset" && !isEmail(email)) problems.email = "Enter a valid email address.";
    if (mode === "sign-in" && !password) problems.password = "Enter your password.";
    if (mode === "register" || mode === "reset") {
      const problem = passwordProblem(password);
      if (problem) problems.password = problem;
    }
    setFieldErrors(problems);
    return Object.keys(problems).length === 0;
  };

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    if (!validate()) return;
    setBusy(true);
    try {
      if (mode === "sign-in") {
        const { error: failure } = await authClient.signIn.email({
          email: email.trim(),
          password,
        });
        if (failure) return setError(messageFor(failure));
        router.replace(destination);
        router.refresh();
      } else if (mode === "register") {
        const { error: failure } = await authClient.signUp.email({
          name: name.trim(),
          email: email.trim(),
          password,
          callbackURL: `/auth/verify-email?status=verified&next=${encodeURIComponent(destination)}`,
        });
        if (failure) return setError(messageFor(failure));
        // Same screen whether or not the email already existed.
        setDone("verify");
      } else if (mode === "forgot") {
        const { error: failure } = await authClient.requestPasswordReset({
          email: email.trim(),
          redirectTo: "/auth/reset-password",
        });
        if (failure && failure.status === 429) return setError(messageFor(failure));
        setDone("reset-sent");
      } else {
        if (!token) return setError(messageFor({ code: "INVALID_TOKEN" }));
        const { error: failure } = await authClient.resetPassword({
          newPassword: password,
          token,
        });
        if (failure) return setError(messageFor(failure));
        setDone("reset-done");
      }
    } catch {
      setError(GENERIC);
    } finally {
      setBusy(false);
    }
  }

  async function social(provider: "google" | "github") {
    setError("");
    setBusy(true);
    const { error: failure } = await authClient.signIn.social({
      provider,
      callbackURL: destination,
      errorCallbackURL: `/auth${q}`,
      newUserCallbackURL: destination,
    });
    if (failure) {
      setError(messageFor(failure));
      setBusy(false);
    }
  }

  if (done) {
    const messages = {
      verify: {
        title: "Check your inbox",
        body: `If ${email.trim()} can be used for a new account, we have sent a verification link. It expires in 24 hours. If you already have an account, sign in instead.`,
      },
      "reset-sent": {
        title: "Check your inbox",
        body: "If an account exists for that email, a reset link is on its way. It expires in 1 hour.",
      },
      "reset-done": {
        title: "Password updated",
        body: "All other devices were signed out. Sign in with your new password.",
      },
    }[done];
    return (
      <>
        <h1>
          {messages.title}
          <em>.</em>
        </h1>
        <p className="auth-note" role="status">
          <MailCheck size={16} style={{ verticalAlign: "-3px", marginRight: 6 }} />
          {messages.body}
        </p>
        <div className="auth-links">
          <Link href={`/auth${q}`} className="text-link">
            Go to sign in
          </Link>
        </div>
      </>
    );
  }

  return (
    <>
      <h1>
        {text.title}
        <em>.</em>
      </h1>
      <p>{text.lead}</p>
      {(mode === "sign-in" || mode === "register") && (googleEnabled || githubEnabled) && (
        <>
          <div className="auth-form" style={{ marginBottom: 0 }}>
            {googleEnabled && (
            <button type="button" className="auth-google" onClick={() => void social("google")} disabled={busy}>
              <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
                <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.2C12.4 13.6 17.7 9.5 24 9.5z" />
                <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.6 5.9c4.5-4.1 7-10.2 7-17.6z" />
                <path fill="#FBBC05" d="M10.5 28.6A14.5 14.5 0 0 1 9.5 24c0-1.6.3-3.1.8-4.6l-7.9-6.2A24 24 0 0 0 0 24c0 3.9.9 7.5 2.6 10.8l7.9-6.2z" />
                <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.6-4.1-13.5-9.9l-7.9 6.2C6.5 42.6 14.6 48 24 48z" />
              </svg>
              Continue with Google
            </button>
            )}
            {githubEnabled && (
              <button type="button" className="auth-google" onClick={() => void social("github")} disabled={busy}>
                <svg width="18" height="18" viewBox="0 0 16 16" aria-hidden="true" fill="currentColor">
                  <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8z" />
                </svg>
                Continue with GitHub
              </button>
            )}
          </div>
          <div className="auth-divider">or use email</div>
        </>
      )}
      <form className="auth-form" onSubmit={onSubmit} noValidate>
        {mode === "register" && (
          <label>
            Name
            <input
              name="name"
              autoComplete="name"
              maxLength={80}
              value={name}
              onChange={(event) => setName(event.target.value)}
              aria-invalid={Boolean(fieldErrors.name)}
              aria-describedby={fieldErrors.name ? "err-name" : undefined}
            />
            {fieldErrors.name && (
              <span id="err-name" className="form-error">
                {fieldErrors.name}
              </span>
            )}
          </label>
        )}
        {mode !== "reset" && (
          <label>
            Email
            <input
              name="email"
              type="email"
              autoComplete="email"
              inputMode="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              aria-invalid={Boolean(fieldErrors.email)}
              aria-describedby={fieldErrors.email ? "err-email" : undefined}
            />
            {fieldErrors.email && (
              <span id="err-email" className="form-error">
                {fieldErrors.email}
              </span>
            )}
          </label>
        )}
        {mode !== "forgot" && (
          <label>
            {mode === "reset" ? "New password" : "Password"}
            <input
              name="password"
              type="password"
              autoComplete={mode === "sign-in" ? "current-password" : "new-password"}
              maxLength={128}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              aria-invalid={Boolean(fieldErrors.password)}
              aria-describedby={fieldErrors.password ? "err-password" : undefined}
            />
            {mode !== "sign-in" && !fieldErrors.password && (
              <span className="field-hint">At least 10 characters, with a letter and a number.</span>
            )}
            {fieldErrors.password && (
              <span id="err-password" className="form-error">
                {fieldErrors.password}
              </span>
            )}
          </label>
        )}
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        {mode === "register" && (
          <span className="field-hint">
            <Link href="/privacy" className="text-link">How Prompy counts visits</Link>
          </span>
        )}
        <button type="submit" className="button button-dark" disabled={busy}>
          {busy ? "Please wait…" : text.submit}
          {!busy && <ArrowRight size={16} />}
        </button>
      </form>
      <div className="auth-links">
        {mode === "sign-in" && (
          <>
            <Link href={`/auth/register${q}`} className="text-link">
              Create an account
            </Link>
            <Link href="/auth/forgot-password" className="text-link">
              Forgot password?
            </Link>
          </>
        )}
        {mode === "register" && (
          <Link href={`/auth${q}`} className="text-link">
            Already have an account? Sign in
          </Link>
        )}
        {(mode === "forgot" || mode === "reset") && (
          <Link href="/auth" className="text-link">
            Back to sign in
          </Link>
        )}
      </div>
    </>
  );
}
