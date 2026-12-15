"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { field, secret, type FormState } from "@/lib/auth/form-state";
import { clientIp, userAgentOf } from "@/lib/auth/ip";
import { validateNewPassword } from "@/lib/auth/password";
import { LIMITS, PASSWORD } from "@/lib/auth/policy";
import { recordAuthEvent } from "@/lib/server/auth/events";
import { TOKEN_PATTERN } from "@/lib/server/auth/hash";
import { completeLink, peekLink, type LinkKind } from "@/lib/server/auth/links";
import { withinLimit } from "@/lib/server/auth/rate-limit";

const DEAD_LINK = "This link has expired or was already used. Ask for a new one.";

async function choosePassword(kind: LinkKind, formData: FormData): Promise<FormState | "done"> {
  const token = field(formData, "token", 64);
  const password = secret(formData, "password", PASSWORD.max + 1);
  const confirm = secret(formData, "confirm", PASSWORD.max + 1);
  const requestHeaders = await headers();
  const ip = clientIp(requestHeaders);
  const userAgent = userAgentOf(requestHeaders);

  if (!TOKEN_PATTERN.test(token)) return { error: DEAD_LINK };
  if (!(await withinLimit("link-ip", ip, LIMITS.linkPerIp))) return { error: "Too many attempts. Wait a few minutes and try again." };

  const link = await peekLink(token, kind);
  if (!link) return { error: DEAD_LINK };
  const problem = validateNewPassword(password, confirm, link.email);
  if (problem) return { error: problem };

  const done = await completeLink({ token, kind, password });
  if (!done) return { error: DEAD_LINK };
  await recordAuthEvent({ type: kind === "invite" ? "invite_accepted" : "reset_done", adminUserId: done.adminUserId, ip, userAgent });
  return "done";
}

export async function acceptInviteAction(_state: FormState, formData: FormData): Promise<FormState> {
  const result = await choosePassword("invite", formData);
  if (result !== "done") return result;
  redirect("/sign-in?welcome=1");
}

export async function resetPasswordAction(_state: FormState, formData: FormData): Promise<FormState> {
  const result = await choosePassword("reset", formData);
  if (result !== "done") return result;
  redirect("/sign-in?reset=1");
}

