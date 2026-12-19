import "server-only";

import { db } from "@/lib/db";

import { lockoutEmail } from "../../auth/email-templates";
import { ALERT_COOLDOWN, isAlertRecipient, lockoutAlertDecision } from "../../security/alerts";
import { authEnv } from "../env";
import { sendMail } from "../mail";

/** Whether an email provider is set up, so alerts can really be sent. The Security page says so honestly. */
export function lockoutAlertsConfigured(): boolean {
  const env = authEnv();
  return !!env.resendApiKey && !!env.emailFrom;
}

/**
 * Emails the active admins and superadmin when a staff login locks after repeated wrong
 * passwords: only if email is configured, at most once per person per hour, and never to the
 * person locked out. The email carries the person's name and the time, no address or IP. It is
 * called after the lock event is recorded, and a failure here never affects the sign-in.
 */
export async function alertAdminsOfLockout(adminUserId: string, now: Date = new Date()): Promise<{ decision: string; sent: number }> {
  const configured = lockoutAlertsConfigured();
  if (!configured) return { decision: lockoutAlertDecision({ configured, recentLockStarts: 0 }), sent: 0 };
  const since = new Date(now.getTime() - ALERT_COOLDOWN * 60_000);
  const recent = await db.adminAuthEvent.count({ where: { adminUserId, eventType: "locked", reason: "too_many_failures", occurredAt: { gte: since } } });
  const decision = lockoutAlertDecision({ configured, recentLockStarts: recent });
  if (decision !== "send") return { decision, sent: 0 };

  const person = await db.adminUser.findUnique({ where: { id: adminUserId }, select: { name: true } });
  const staff = await db.$queryRaw<{ admin_user_id: string; name: string; email: string; role: string; disabled_at: Date | null }[]>`
    SELECT "admin_user_id", "name", "email", "role", "disabled_at" FROM "admin_staff_list"`;
  const recipients = staff.filter((member) => isAlertRecipient({ adminUserId: member.admin_user_id, role: member.role, disabledAt: member.disabled_at }, adminUserId));
  const mail = lockoutEmail({ name: person?.name ?? "A staff member", whenText: `${now.toISOString().slice(0, 16).replace("T", " ")} UTC`, url: `${authEnv().baseUrl}/security` });
  let sent = 0;
  for (const member of recipients) {
    try {
      await sendMail(member.email, mail);
      sent += 1;
    } catch {
      // One address failing must not stop the others.
    }
  }
  return { decision, sent };
}
