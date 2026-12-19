/**
 * When a staff lockout is worth an email to the admins. Pure and tested: the server wrapper
 * (lib/server/auth/alerts.ts) only gathers the facts and sends. No email is ever sent, and none
 * is claimed, unless an email provider is configured.
 */
import { ALERT_COOLDOWN_MINUTES } from "./rules";

export type AlertDecision = "send" | "not_configured" | "not_recorded" | "already_alerted";

/**
 * `ownLockRecorded` is whether this lock's own event was written (without it nothing can be told
 * apart from a repeat, so no email is sent). `earlierLockStarts` counts lock starts for the same
 * person in the cooldown window that come before this one. Only the first lock of the window sends,
 * so two locks that commit together cannot both stay quiet or both send.
 */
export function lockoutAlertDecision(input: { configured: boolean; ownLockRecorded: boolean; earlierLockStarts: number }): AlertDecision {
  if (!input.configured) return "not_configured";
  if (!input.ownLockRecorded) return "not_recorded";
  return input.earlierLockStarts === 0 ? "send" : "already_alerted";
}

export const ALERT_COOLDOWN = ALERT_COOLDOWN_MINUTES;

/** Whether this login should get the alert: an admin or superadmin who is not the person locked out. Whether the login may be used at all (banned, switched off, no second step) is decided by `loadStaffAccess` rules before this. */
export function isAlertRecipient(staff: { adminUserId: string; role: string }, lockedAdminUserId: string): boolean {
  if (staff.adminUserId === lockedAdminUserId) return false;
  const roles = staff.role.replace(/ /g, "").split(",");
  return roles.includes("admin") || roles.includes("superadmin");
}
