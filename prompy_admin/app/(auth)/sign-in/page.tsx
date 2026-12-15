import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { safeNext } from "@/lib/auth/redirect";
import { getStaff } from "@/lib/server/auth/staff";
import { SignInForm } from "./sign-in-form";

export const metadata: Metadata = { title: "Sign in" };

const NOTICES: Record<string, string> = {
  expired: "Your sign-in expired. Please start again.",
  welcome: "Your password is set. Sign in to continue.",
  reset: "Your password is changed. Sign in with the new one.",
};

export default async function SignInPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const next = safeNext(typeof params.next === "string" ? params.next : undefined);
  if (await getStaff()) redirect(next);

  const notice = ["expired", "welcome", "reset"].find((key) => params[key]);
  return (
    <>
      <h1>Sign in</h1>
      <p className="muted">Staff only. After your password we email you a code.</p>
      {notice ? <p className="form-notice">{NOTICES[notice]}</p> : null}
      <SignInForm next={next} />
      <p className="muted small">
        <Link href="/forgot-password">Forgot your password?</Link>
      </p>
    </>
  );
}
