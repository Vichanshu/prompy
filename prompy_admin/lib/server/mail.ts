import "server-only";

import { after } from "next/server";

import type { Mail } from "../auth/email-templates";
import { authEnv } from "./env";

export class MailNotConfiguredError extends Error {
  constructor() {
    super("Email delivery is not configured. Set RESEND_API_KEY and ADMIN_EMAIL_FROM.");
  }
}

/**
 * Sends one email through Resend. Without a key it throws in production, so a
 * sign-in code is never silently lost; in local development it prints the
 * message to the server console with a clear "NOT SENT" banner instead.
 */
export async function sendMail(to: string, mail: Mail): Promise<void> {
  const env = authEnv();
  if (!env.resendApiKey || !env.emailFrom) {
    if (process.env.NODE_ENV === "development") {
      console.warn(
        ["", "[prompy-admin:mail] EMAIL NOT SENT: no email provider is configured.", `[prompy-admin:mail] To: ${to}`, `[prompy-admin:mail] Subject: ${mail.subject}`, `[prompy-admin:mail] ${mail.text}`, ""].join("\n"),
      );
      return;
    }
    throw new MailNotConfiguredError();
  }

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.resendApiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: env.emailFrom, to: [to], subject: mail.subject, text: mail.text, html: mail.html }),
    signal: AbortSignal.timeout(10_000),
  });
  // Status only: the response body can echo the address or the message.
  if (!response.ok) throw new Error(`The email provider rejected the message (${response.status}).`);
}

/** Runs work after the response inside a request, else straight away; failures are logged, never thrown. */
export function runInBackground(task: Promise<unknown>, label: string) {
  const guarded = task.catch((error: unknown) => {
    console.error(`[prompy-admin] ${label} failed:`, error instanceof Error ? error.message : "unknown error");
  });
  try {
    after(guarded);
  } catch {
    // Outside a request scope (scripts, tests): the promise is already running.
  }
}
