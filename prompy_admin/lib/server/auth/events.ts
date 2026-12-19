import "server-only";

import { db } from "@/lib/db";

import { sha256 } from "./hash";

export type AuthEventType =
  | "password_failed" | "password_ok" | "code_sent" | "code_failed" | "sign_in"
  | "locked" | "rate_limited" | "sign_out" | "session_refused"
  | "invite_issued" | "invite_accepted" | "reset_requested" | "reset_done"
  | "step_up_ok" | "step_up_failed";

export type AuthEventInput = {
  type: AuthEventType;
  adminUserId?: string | null;
  /** The email that was typed. Only its hash is stored. */
  email?: string | null;
  ip?: string;
  userAgent?: string;
  /** A short code such as "wrong_password", never free text. */
  reason?: string;
};

/**
 * Appends to the sign-in record (admin_auth_event). A failure to write is
 * logged and does not break the sign-in itself. Returns the new event's id, or null when it
 * could not be written.
 */
export async function recordAuthEvent(event: AuthEventInput): Promise<string | null> {
  try {
    const created = await db.adminAuthEvent.create({
      data: {
        eventType: event.type,
        adminUserId: event.adminUserId ?? null,
        identifierHash: event.email ? sha256(event.email.trim().toLowerCase()) : null,
        ipAddress: event.ip?.slice(0, 64) ?? null,
        userAgent: event.userAgent?.slice(0, 300) || null,
        reason: event.reason?.slice(0, 60) ?? null,
      },
      select: { id: true },
    });
    return created.id;
  } catch (error) {
    console.error("[prompy-admin] could not record a sign-in event:", error instanceof Error ? error.message : "unknown error");
    return null;
  }
}
