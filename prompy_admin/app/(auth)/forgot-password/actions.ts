"use server";

import { headers } from "next/headers";

import { resetEmail } from "@/lib/auth/email-templates";
import { field, isEmailLike, type FormState } from "@/lib/auth/form-state";
import { clientIp, userAgentOf } from "@/lib/auth/ip";
import { LIMITS, RESET_TTL_MINUTES } from "@/lib/auth/policy";
import { authEnv } from "@/lib/server/env";
import { recordAuthEvent } from "@/lib/server/auth/events";
import { issueResetLink } from "@/lib/server/auth/links";
import { withinLimit } from "@/lib/server/auth/rate-limit";
import { runInBackground, sendMail } from "@/lib/server/mail";

/** The same answer whether or not the address has a staff login, so it cannot be used to find out. */
const SAME_ANSWER: FormState = {
  message: "If that address has a staff login, we have emailed a link to choose a new password. It works once for an hour.",
};

export async function forgotPasswordAction(_state: FormState, formData: FormData): Promise<FormState> {
  const email = field(formData, "email", 254).toLowerCase();
  if (!isEmailLike(email)) return { error: "Enter your email address." };

  const requestHeaders = await headers();
  const ip = clientIp(requestHeaders);
  const userAgent = userAgentOf(requestHeaders);

  const allowed = (await withinLimit("forgot-ip", ip, LIMITS.forgotPerIp)) && (await withinLimit("forgot-email", email, LIMITS.forgotPerEmail));
  if (!allowed) {
    await recordAuthEvent({ type: "rate_limited", email, ip, userAgent, reason: "forgot" });
    return SAME_ANSWER;
  }

  const link = await issueResetLink(email);
  await recordAuthEvent({ type: "reset_requested", adminUserId: link?.adminUserId, email, ip, userAgent, reason: link ? "sent" : "no_login" });
  if (link) {
    const url = `${authEnv().baseUrl}/reset/${link.token}`;
    runInBackground(sendMail(link.email, resetEmail({ name: link.name, url, minutes: RESET_TTL_MINUTES })), "password reset email");
  }
  return SAME_ANSWER;
}
