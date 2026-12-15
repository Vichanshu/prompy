"use server";

import { z } from "zod";

import { inviteEmail } from "@/lib/auth/email-templates";
import { ROLE_LABELS, INVITABLE_ROLES } from "@/lib/auth/roles";
import { adminFormAction, finish } from "@/lib/server/admin-action";
import { ActionError } from "@/lib/server/action-core";
import { authEnv } from "@/lib/server/env";
import { reissueInvite, inviteStaff, removeStaff, revokeStaffSessions, setLoginDisabled, setStaffRole, STAFF_ERRORS } from "@/lib/server/auth/staff-admin";
import { sendMail } from "@/lib/server/mail";

/**
 * Staff management: superadmin only, a fresh emailed code for each change, and
 * one audited database function per action. Each action goes through
 * adminFormAction, which checks the origin, the session and role, the
 * permission, the code, the input and a write limit before the handler runs.
 */
const email = z.string().trim().toLowerCase().min(3).max(254).regex(/^[^\s@]{1,64}@[^\s@]{1,255}$/);
const roleField = z.enum(INVITABLE_ROLES);
const target = z.string().trim().min(1).max(64);

const inviteAction = adminFormAction({
  permission: "staff.invite",
  schema: z.strictObject({ email, role: roleField }),
  async handler({ email, role }, actor) {
    const invite = await inviteStaff({ actorPrompyUserId: actor.prompyUserId, email, role });
    const url = `${authEnv().baseUrl}/invite/${invite.token}`;
    await sendMail(invite.email, inviteEmail({ name: invite.name, roleLabel: ROLE_LABELS[role], url, hours: invite.hours })).catch(() => {
      throw new ActionError("mail_failed", STAFF_ERRORS.mail_failed);
    });
  },
});

export async function inviteStaffAction(formData: FormData): Promise<void> {
  const result = await inviteAction(formData);
  finish(result, "/staff", "invited");
}

const roleAction = adminFormAction({
  permission: "staff.set_role",
  schema: z.strictObject({ target, role: roleField }),
  handler: ({ target, role }, actor) => setStaffRole({ actorPrompyUserId: actor.prompyUserId, targetPrompyUserId: target, role }),
});
export async function changeRoleAction(formData: FormData): Promise<void> {
  finish(await roleAction(formData), "/staff", "role_changed");
}

const removeAction = adminFormAction({
  permission: "staff.remove",
  schema: z.strictObject({ target }),
  handler: ({ target }, actor) => removeStaff({ actorPrompyUserId: actor.prompyUserId, targetPrompyUserId: target }),
});
export async function removeStaffAction(formData: FormData): Promise<void> {
  finish(await removeAction(formData), "/staff", "removed");
}

const disableAction = adminFormAction({
  permission: "staff.disable",
  schema: z.strictObject({ target, disabled: z.enum(["true", "false"]) }),
  handler: ({ target, disabled }, actor) =>
    setLoginDisabled({ actorPrompyUserId: actor.prompyUserId, targetPrompyUserId: target, disabled: disabled === "true" }),
});
export async function setLoginDisabledAction(formData: FormData): Promise<void> {
  const switchedOff = formData.get("disabled") === "true";
  finish(await disableAction(formData), "/staff", switchedOff ? "disabled" : "enabled");
}

const revokeAction = adminFormAction({
  permission: "staff.revoke_sessions",
  schema: z.strictObject({ target }),
  handler: ({ target }, actor) => revokeStaffSessions({ actorPrompyUserId: actor.prompyUserId, targetPrompyUserId: target }),
});
export async function revokeSessionsAction(formData: FormData): Promise<void> {
  finish(await revokeAction(formData), "/staff", "signed_out");
}

const reissueAction = adminFormAction({
  permission: "staff.reissue_invite",
  schema: z.strictObject({ target }),
  async handler({ target }, actor) {
    const invite = await reissueInvite({ actorPrompyUserId: actor.prompyUserId, targetPrompyUserId: target });
    const url = `${authEnv().baseUrl}/invite/${invite.token}`;
    await sendMail(invite.email, inviteEmail({ name: invite.name, roleLabel: "staff", url, hours: invite.hours })).catch(() => {
      throw new ActionError("mail_failed", STAFF_ERRORS.mail_failed);
    });
  },
});
export async function reissueInviteAction(formData: FormData): Promise<void> {
  const result = await reissueAction(formData);
  finish(result, "/staff", "reissued");
}
