import "server-only";

import { db } from "@/lib/db";

import { staffRoleOf, type StaffRole } from "../../auth/roles";

export type StaffAccess = {
  adminUserId: string;
  prompyUserId: string;
  loginEmail: string;
  role: StaffRole;
};

type AccessRow = {
  admin_user_id: string;
  prompy_user_id: string;
  login_email: string;
  prompy_email: string;
  prompy_email_verified: boolean;
  role: string;
  is_banned_now: boolean;
  disabled_at: Date | null;
  two_factor_enabled: boolean;
};

/**
 * Whether a staff login may be used right now, read fresh from the Prompy
 * account every time: still a reviewer, admin or superadmin, not banned, email
 * verified and unchanged, login not switched off, two-factor on. Returns null
 * for anything else. The role is never copied into the login, so demoting or
 * banning someone in Prompy takes effect on their very next request.
 */
export function evaluateAccess(row: AccessRow | undefined): StaffAccess | null {
  if (!row) return null;
  const role = staffRoleOf(row.role);
  if (!role) return null;
  if (row.is_banned_now || row.disabled_at || !row.prompy_email_verified || !row.two_factor_enabled) return null;
  if (row.login_email.toLowerCase() !== row.prompy_email.toLowerCase()) return null;
  return {
    adminUserId: row.admin_user_id,
    prompyUserId: row.prompy_user_id,
    loginEmail: row.login_email,
    role,
  };
}

/** Every login that may be used right now, by the same rules as `loadStaffAccess` (not banned, not switched off, still staff, verified, second step on). */
export async function loadAllStaffAccess(): Promise<StaffAccess[]> {
  const rows = await db.$queryRaw<AccessRow[]>`
    SELECT "admin_user_id", "prompy_user_id", "login_email", "prompy_email", "prompy_email_verified",
           "role", "is_banned_now", "disabled_at", "two_factor_enabled"
      FROM "admin_staff_access"`;
  return rows.map((row) => evaluateAccess(row)).filter((access): access is StaffAccess => access !== null);
}

export async function loadStaffAccess(adminUserId: string): Promise<StaffAccess | null> {
  const rows = await db.$queryRaw<AccessRow[]>`
    SELECT "admin_user_id", "prompy_user_id", "login_email", "prompy_email", "prompy_email_verified",
           "role", "is_banned_now", "disabled_at", "two_factor_enabled"
      FROM "admin_staff_access" WHERE "admin_user_id" = ${adminUserId}`;
  return evaluateAccess(rows[0]);
}
