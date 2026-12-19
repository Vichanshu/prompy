/**
 * When a staff lockout is worth an email to the admins. Pure and tested: the server wrapper
 * (lib/server/auth/alerts.ts) only gathers the facts and sends. No email is ever sent, and none
 * is claimed, unless an email provider is configured.
 */
import { ALERT_COOLDOWN_MINUTES } from "./rules";

export type AlertDecision = "send" | "not_configured" | "already_alerted";

/**
 * `recentLockStarts` counts the lock-start events for this person in the cooldown window,
 * including the one just recorded. One means this is the first lock in the window: send. More
 * means an alert already went out for them within the hour (or would have): stay quiet.
 */
export function lockoutAlertDecision(input: { configured: boolean; recentLockStarts: number }): AlertDecision {
  if (!input.configured) return "not_configured";
  return input.recentLockStarts <= 1 ? "send" : "already_alerted";
}

export const ALERT_COOLDOWN = ALERT_COOLDOWN_MINUTES;

/** Whether this stored staff login should get the alert: an active admin or superadmin who is not the person locked out. */
export function isAlertRecipient(staff: { adminUserId: string; role: string; disabledAt: Date | null }, lockedAdminUserId: string): boolean {
  if (staff.disabledAt || staff.adminUserId === lockedAdminUserId) return false;
  const roles = staff.role.replace(/ /g, "").split(",");
  return roles.includes("admin") || roles.includes("superadmin");
}
