"use server";

import { redirect } from "next/navigation";

import { inviteEmail } from "@/lib/auth/email-templates";
import { field, isEmailLike } from "@/lib/auth/form-state";
import { ROLE_LABELS, isInvitableRole } from "@/lib/auth/roles";
import { authEnv } from "@/lib/server/env";
import { hasFreshCode, requireStaff } from "@/lib/server/auth/staff";
import { inviteStaff, removeStaff, setStaffRole, staffErrorKey } from "@/lib/server/auth/staff-admin";
import { sendMail } from "@/lib/server/mail";

/**
 * Staff management is for the superadmin only and needs a fresh emailed code.
 * Each action checks both itself (the page checks too, but never trust it), and
 * the database function checks the actor a third time and writes the audit entry.
 */
async function superadminWithCode() {
  const staff = await requireStaff("superadmin");
  if (!hasFreshCode(staff)) redirect("/step-up?next=/staff");
  return staff;
}

export async function inviteStaffAction(formData: FormData): Promise<void> {
  const staff = await superadminWithCode();
  const email = field(formData, "email", 254).toLowerCase();
  const role = field(formData, "role", 20);
  if (!isEmailLike(email) || !isInvitableRole(role)) redirect("/staff?error=bad_input");

  let invite;
  try {
    invite = await inviteStaff({ actorPrompyUserId: staff.prompyUserId, email, role });
  } catch (error) {
    redirect(`/staff?error=${staffErrorKey(error)}`);
  }

  let sent = true;
  try {
    const url = `${authEnv().baseUrl}/invite/${invite.token}`;
    await sendMail(invite.email, inviteEmail({ name: invite.name, roleLabel: ROLE_LABELS[role], url, hours: invite.hours }));
  } catch {
    sent = false;
  }
  redirect(sent ? "/staff?notice=invited" : "/staff?error=mail_failed");
}

export async function changeRoleAction(formData: FormData): Promise<void> {
  const staff = await superadminWithCode();
  const target = field(formData, "target", 64);
  const role = field(formData, "role", 20);
  if (!target || !isInvitableRole(role)) redirect("/staff?error=bad_input");
  try {
    await setStaffRole({ actorPrompyUserId: staff.prompyUserId, targetPrompyUserId: target, role });
  } catch (error) {
    redirect(`/staff?error=${staffErrorKey(error)}`);
  }
  redirect("/staff?notice=role_changed");
}

export async function removeStaffAction(formData: FormData): Promise<void> {
  const staff = await superadminWithCode();
  const target = field(formData, "target", 64);
  if (!target) redirect("/staff?error=bad_input");
  try {
    await removeStaff({ actorPrompyUserId: staff.prompyUserId, targetPrompyUserId: target });
  } catch (error) {
    redirect(`/staff?error=${staffErrorKey(error)}`);
  }
  redirect("/staff?notice=removed");
}
