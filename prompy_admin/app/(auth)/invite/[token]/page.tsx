import type { Metadata } from "next";
import Link from "next/link";

import { peekLink } from "@/lib/server/auth/links";
import { acceptInviteAction } from "../../link-actions";
import { PasswordForm } from "../../link-form";

export const metadata: Metadata = { title: "Choose your password", referrer: "no-referrer" };

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const link = await peekLink(token, "invite");
  if (!link) {
    return (
      <>
        <h1>This invite is no longer valid</h1>
        <p className="muted">It has expired or was already used. Ask the superadmin to invite you again.</p>
        <p className="muted small">
          <Link href="/sign-in">Go to sign in</Link>
        </p>
      </>
    );
  }
  return (
    <>
      <h1>Welcome, {link.name}</h1>
      <p className="muted">Choose a password for the Prompy admin website. You will sign in with it and a code we email you.</p>
      <PasswordForm token={token} email={link.email} action={acceptInviteAction} button="Save password" />
    </>
  );
}
