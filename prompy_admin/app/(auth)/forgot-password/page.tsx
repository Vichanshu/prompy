import type { Metadata } from "next";
import Link from "next/link";

import { ForgotForm } from "./forgot-form";

export const metadata: Metadata = { title: "Forgot your password" };

export default function ForgotPasswordPage() {
  return (
    <>
      <h1>Forgot your password?</h1>
      <p className="muted">Enter your staff email address and we will email you a link to choose a new one.</p>
      <ForgotForm />
      <p className="muted small">
        <Link href="/sign-in">Back to sign in</Link>
      </p>
    </>
  );
}
