import "server-only";

import { db } from "@/lib/db";

import { lockoutEmail } from "../../auth/email-templates";
import { ALERT_COOLDOWN, isAlertRecipient, lockoutAlertDecision } from "../../security/alerts";
import { authEnv } from "../env";
import { loadAllStaffAccess } from "./access";
import { sendMail } from "../mail";

/** Whether an email provider is set up, so alerts can really be sent. The Security page says so honestly. */
export function lockoutAlertsConfigured(): boolean {
  const env = authEnv();
  return !!env.resendApiKey && !!env.emailFrom;
}

/**
 * Emails the active admins and superadmin when a staff login locks after repeated wrong
 * passwords: only if email is configured, only for the first lock of the person in the hour (the
 * one whose own event came first, so two locks that commit together send exactly one email), and
 * never to the person locked out, a banned admin or a switched-off login. The email carries the
 * person's name and the time, no address or IP. A failure here never affects the sign-in.
 */
export async function alertAdminsOfLockout(adminUserId: string, lockEventId: string, now: Date = new Date()): Promise<{ decision: string; sent: number }> {
  const configured = lockoutAlertsConfigured();
  if (!configured) return { decision: lockoutAlertDecision({ configured, ownLockRecorded: false, earlierLockStarts: 0 }), sent: 0 };
  const own = await db.adminAuthEvent.findFirst({ where: { id: lockEventId, adminUserId, eventType: "locked", reason: "too_many_failures" }, select: { id: true, occurredAt: true } });
  const since = own ? new Date(own.occurredAt.getTime() - ALERT_COOLDOWN * 60_000) : now;
  const earlier = own
    ? await db.adminAuthEvent.count({
        where: {
          adminUserId, eventType: "locked", reason: "too_many_failures", occurredAt: { gte: since },
          OR: [{ occurredAt: { lt: own.occurredAt } }, { occurredAt: own.occurredAt, id: { lt: own.id } }],
        },
      })
    : 0;
  const decision = lockoutAlertDecision({ configured, ownLockRecorded: !!own, earlierLockStarts: earlier });
  if (decision !== "send") return { decision, sent: 0 };

  const person = await db.adminUser.findUnique({ where: { id: adminUserId }, select: { name: true } });
  const recipients = (await loadAllStaffAccess()).filter((member) => isAlertRecipient({ adminUserId: member.adminUserId, role: member.role }, adminUserId));
  const mail = lockoutEmail({ name: person?.name ?? "A staff member", whenText: `${now.toISOString().slice(0, 16).replace("T", " ")} UTC`, url: `${authEnv().baseUrl}/security` });
  let sent = 0;
  for (const member of recipients) {
    try {
      await sendMail(member.loginEmail, mail);
      sent += 1;
    } catch {
      // One address failing must not stop the others.
    }
  }
  return { decision, sent };
}
