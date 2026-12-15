"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { CODE_PATTERN, field, type FormState } from "@/lib/auth/form-state";
import { safeNext } from "@/lib/auth/redirect";
import { confirmStepUp, sendStepUpCode } from "@/lib/server/auth/flows";
import { requireStaff } from "@/lib/server/auth/staff";

/** Emails a fresh code to the signed-in person. */
export async function sendStepUpAction(): Promise<FormState> {
  const staff = await requireStaff();
  const result = await sendStepUpCode({ headers: await headers(), adminUserId: staff.adminUserId });
  if (!result.ok) return { error: result.error };
  return { sent: true, message: "We emailed you a code." };
}

/** Checks the code; for the next 10 minutes risky actions are allowed. */
export async function confirmStepUpAction(_state: FormState, formData: FormData): Promise<FormState> {
  const staff = await requireStaff();
  const code = field(formData, "code", 12).replace(/\s+/g, "");
  const next = safeNext(field(formData, "next", 200));
  if (!CODE_PATTERN.test(code)) return { sent: true, error: "Enter the 6-digit code from the email." };

  const result = await confirmStepUp({ headers: await headers(), adminUserId: staff.adminUserId, sessionId: staff.sessionId, code });
  if (!result.ok) return { sent: true, error: result.error };
  redirect(next);
}
