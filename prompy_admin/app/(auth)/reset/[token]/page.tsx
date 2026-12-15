import type { Metadata } from "next";
import Link from "next/link";

import { peekLink } from "@/lib/server/auth/links";
import { resetPasswordAction } from "../../link-actions";
import { PasswordForm } from "../../link-form";

export const metadata: Metadata = { title: "Choose a new password", referrer: "no-referrer" };

export default async function ResetPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const link = await peekLink(token, "reset");
  if (!link) {
    return (
      <>
        <h1>This link is no longer valid</h1>
        <p className="muted">It has expired or was already used.</p>
        <p className="muted small">
          <Link href="/forgot-password">Ask for a new one</Link>
        </p>
      </>
    );
  }
  return (
    <>
      <h1>Choose a new password</h1>
      <p className="muted">All your other sessions will be signed out.</p>
      <PasswordForm token={token} email={link.email} action={resetPasswordAction} button="Change password" />
    </>
  );
}
