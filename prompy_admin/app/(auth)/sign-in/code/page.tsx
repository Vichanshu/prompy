import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { cookieName } from "@/lib/auth/cookies";
import { OTP } from "@/lib/auth/policy";
import { safeNext } from "@/lib/auth/redirect";
import { CodeForm } from "./code-form";

export const metadata: Metadata = { title: "Enter your code" };

export default async function CodePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const next = safeNext(typeof params.next === "string" ? params.next : undefined);
  // Without the sign-in challenge cookie there is nothing to confirm.
  if (!(await cookies()).has(cookieName("two_factor"))) redirect("/sign-in?expired=1");

  return (
    <>
      <h1>Check your email</h1>
      <p className="muted">
        We sent a {OTP.digits}-digit code to the email address of your staff login. It works once and expires in{" "}
        {OTP.minutes} minutes.
      </p>
      <CodeForm next={next} />
      <p className="muted small">
        <Link href="/sign-in">Start again</Link>
      </p>
    </>
  );
}
