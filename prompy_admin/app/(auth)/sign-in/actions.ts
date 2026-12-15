"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { CODE_PATTERN, field, isEmailLike, secret, type FormState } from "@/lib/auth/form-state";
import { GENERIC_SIGN_IN_ERROR, PASSWORD } from "@/lib/auth/policy";
import { safeNext } from "@/lib/auth/redirect";
import { finishSignIn, resendSignInCode, startSignIn } from "@/lib/server/auth/flows";

/** Step 1: email and password. A code is emailed and the person moves to the code page. */
export async function signInAction(_state: FormState, formData: FormData): Promise<FormState> {
  const email = field(formData, "email", 254).toLowerCase();
  const password = secret(formData, "password", PASSWORD.max + 1);
  const next = safeNext(field(formData, "next", 200));
  if (!isEmailLike(email) || !password || password.length > PASSWORD.max) return { error: GENERIC_SIGN_IN_ERROR };

  const result = await startSignIn({ email, password, headers: await headers() });
  if (!result.ok) return { error: result.error };
  redirect(`/sign-in/code?next=${encodeURIComponent(next)}`);
}

/** Step 2: the emailed code. */
export async function verifyCodeAction(_state: FormState, formData: FormData): Promise<FormState> {
  const code = field(formData, "code", 12).replace(/\s+/g, "");
  const next = safeNext(field(formData, "next", 200));
  if (!CODE_PATTERN.test(code)) return { error: "Enter the 6-digit code from the email." };

  const result = await finishSignIn({ code, headers: await headers() });
  if (!result.ok) {
    if (result.restart) redirect("/sign-in?expired=1");
    return { error: result.error };
  }
  redirect(next);
}

export async function resendCodeAction(): Promise<FormState> {
  const result = await resendSignInCode({ headers: await headers() });
  if (!result.ok) {
    if (result.restart) redirect("/sign-in?expired=1");
    return { error: result.error };
  }
  return { message: "A new code is on its way. The earlier one still works until it expires." };
}
