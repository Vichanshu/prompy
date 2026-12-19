import { mayActOnOwn, type StaffRole } from "../auth/roles";

/**
 * Whose own prompts the report lists leave out: a reviewer's (so they never see who reported
 * them), nobody's for an admin or the superadmin.
 */
export const ownReportsScope = (staff: { prompyUserId: string; role: StaffRole }): string | null => (mayActOnOwn(staff.role) ? null : staff.prompyUserId);
