import "server-only";

import { db } from "@/lib/db";

import { INVITE_TTL_HOURS } from "../../auth/policy";
import { ROLE_LABELS, staffRoleOf, type InvitableRole, type StaffRole } from "../../auth/roles";
import { TEST_ERRORS } from "../../labels/rules";
import { PROMPT_ERRORS } from "../../prompts/actions";
import { ORDER_ERRORS } from "../../orders/rules";
import { REPORT_ERRORS } from "../../reports/rules";
import { CURATION_ERRORS } from "../../curation/rules";
import { SETTING_ERRORS } from "../../settings/rules";
import { REVIEW_ERRORS } from "../../review/decision";
import { SEARCH_ERRORS } from "../../search/run";
import { TAXONOMY_ERRORS } from "../../taxonomy/rules";
import { USER_ERRORS } from "../../users/actions";
import { WITHDRAWAL_ERRORS } from "../../withdrawals/rules";
import { newToken, sha256 } from "./hash";

export type StaffMember = {
  adminUserId: string;
  prompyUserId: string;
  name: string;
  email: string;
  role: StaffRole | null;
  disabledAt: Date | null;
  lastSignInAt: Date | null;
  createdAt: Date;
  hasPassword: boolean;
  inviteExpiresAt: Date | null;
};

type ListRow = {
  admin_user_id: string; prompy_user_id: string; name: string; email: string; role: string;
  disabled_at: Date | null; last_sign_in_at: Date | null; created_at: Date; has_password: boolean;
  invite_expires_at: Date | null;
};

/** Every staff login, for the superadmin's staff page. */
export async function listStaff(): Promise<StaffMember[]> {
  const rows = await db.$queryRaw<ListRow[]>`
    SELECT "admin_user_id", "prompy_user_id", "name", "email", "role", "disabled_at", "last_sign_in_at",
           "created_at", "has_password", "invite_expires_at"
      FROM "admin_staff_list" ORDER BY "created_at"`;
  return rows.map((row) => ({
    adminUserId: row.admin_user_id,
    prompyUserId: row.prompy_user_id,
    name: row.name,
    email: row.email,
    role: staffRoleOf(row.role),
    disabledAt: row.disabled_at,
    lastSignInAt: row.last_sign_in_at,
    createdAt: row.created_at,
    hasPassword: row.has_password,
    inviteExpiresAt: row.invite_expires_at,
  }));
}

export const STAFF_ERRORS = {
  not_superadmin: "Only the superadmin can do this.",
  user_not_found: "There is no Prompy account with that email address.",
  user_not_eligible: "That account must have a verified email and not be banned.",
  superadmin_fixed: "The superadmin's role and login cannot be changed here.",
  staff_not_found: "That person is not on the staff.",
  bad_role: "Choose reviewer or admin.",
  bad_input: "Check the email address and the role.",
  forbidden: "You do not have permission to do that.",
  wrong_origin: "That request did not come from this site.",
  invalid_input: "Check the form and try again.",
  rate_limited: "Too many changes in a short time. Wait a minute and try again.",
  mail_failed: "The invite was saved, but the email could not be sent. Invite again to send a new link.",
  failed: "That did not work. Try again.",
  ...REVIEW_ERRORS,
  ...TAXONOMY_ERRORS,
  ...SEARCH_ERRORS,
  ...USER_ERRORS,
  ...PROMPT_ERRORS,
  ...REPORT_ERRORS,
  ...TEST_ERRORS,
  ...ORDER_ERRORS,
  ...WITHDRAWAL_ERRORS,
  ...CURATION_ERRORS,
  ...SETTING_ERRORS,
} as const;
export type StaffErrorKey = keyof typeof STAFF_ERRORS;

/** Maps the named errors the staff functions raise to a fixed key (never reflects raw error text). */
export function staffErrorKey(error: unknown): StaffErrorKey {
  const text = error instanceof Error ? error.message : String(error);
  const named: [string, StaffErrorKey][] = [
    ["prompy_admin_not_superadmin", "not_superadmin"],
    ["prompy_admin_user_not_found", "user_not_found"],
    ["prompy_admin_user_not_eligible", "user_not_eligible"],
    ["prompy_admin_superadmin_fixed", "superadmin_fixed"],
    ["prompy_admin_staff_not_found", "staff_not_found"],
    ["prompy_admin_bad_role", "bad_role"],
  ];
  for (const [code, key] of named) if (text.includes(code)) return key;
  return "failed";
}

export type InviteResult = { name: string; email: string; token: string; hours: number };

/**
 * A superadmin invites a Prompy member as reviewer or admin. The database
 * function checks the actor, sets the role, creates the login and stores only
 * the token's hash; the raw token is returned once, to be emailed.
 */
export async function inviteStaff(input: { actorPrompyUserId: string; email: string; role: InvitableRole }): Promise<InviteResult> {
  const token = newToken();
  const expires = new Date(Date.now() + INVITE_TTL_HOURS * 3_600_000);
  const rows = await db.$queryRaw<{ user_name: string; user_email: string }[]>`
    SELECT "out_user_name" AS "user_name", "out_user_email" AS "user_email" FROM "prompy_admin_invite_staff"(
      ${input.actorPrompyUserId}, ${input.email}, ${input.role}, ${sha256(token)}, ${expires}::timestamptz)`;
  const row = rows[0];
  return { name: row.user_name, email: row.user_email, token, hours: INVITE_TTL_HOURS };
}

export async function setStaffRole(input: { actorPrompyUserId: string; targetPrompyUserId: string; role: InvitableRole }) {
  await db.$executeRaw`SELECT "prompy_admin_set_staff_role"(${input.actorPrompyUserId}, ${input.targetPrompyUserId}, ${input.role})`;
}

export async function removeStaff(input: { actorPrompyUserId: string; targetPrompyUserId: string }) {
  await db.$executeRaw`SELECT "prompy_admin_remove_staff"(${input.actorPrompyUserId}, ${input.targetPrompyUserId})`;
}

export async function setLoginDisabled(input: { actorPrompyUserId: string; targetPrompyUserId: string; disabled: boolean }) {
  await db.$executeRaw`SELECT "prompy_admin_set_login_disabled"(${input.actorPrompyUserId}, ${input.targetPrompyUserId}, ${input.disabled})`;
}

export async function revokeStaffSessions(input: { actorPrompyUserId: string; targetPrompyUserId: string }): Promise<number> {
  const rows = await db.$queryRaw<{ n: number }[]>`SELECT "prompy_admin_revoke_staff_sessions"(${input.actorPrompyUserId}, ${input.targetPrompyUserId}) AS n`;
  return Number(rows[0]?.n ?? 0);
}

/** Signs the person out, clears their locks and stores a new single-use invite; returns what the email needs. */
export async function reissueInvite(input: { actorPrompyUserId: string; targetPrompyUserId: string }): Promise<InviteResult> {
  const token = newToken();
  const expires = new Date(Date.now() + INVITE_TTL_HOURS * 3_600_000);
  const rows = await db.$queryRaw<{ out_user_name: string; out_user_email: string }[]>`
    SELECT "out_user_name", "out_user_email" FROM "prompy_admin_reissue_invite"(
      ${input.actorPrompyUserId}, ${input.targetPrompyUserId}, ${sha256(token)}, ${expires}::timestamptz)`;
  return { name: rows[0].out_user_name, email: rows[0].out_user_email, token, hours: INVITE_TTL_HOURS };
}

export const roleLabel = (role: StaffRole | null): string => (role ? ROLE_LABELS[role] : "Member");
