/**
 * Roles on the admin website. The role itself lives in the Prompy account
 * (user.role) and is read on every request; nothing here is stored.
 * superadmin > admin > reviewer.
 */
export const STAFF_ROLES = ["reviewer", "admin", "superadmin"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

/** Roles a superadmin can hand out from the staff page. */
export const INVITABLE_ROLES = ["reviewer", "admin"] as const;
export type InvitableRole = (typeof INVITABLE_ROLES)[number];

const RANK: Record<StaffRole, number> = { reviewer: 1, admin: 2, superadmin: 3 };

export const ROLE_LABELS: Record<StaffRole, string> = {
  reviewer: "Reviewer",
  admin: "Admin",
  superadmin: "Superadmin",
};

export const isStaffRole = (value: unknown): value is StaffRole =>
  typeof value === "string" && (STAFF_ROLES as readonly string[]).includes(value);

export const isInvitableRole = (value: unknown): value is InvitableRole =>
  typeof value === "string" && (INVITABLE_ROLES as readonly string[]).includes(value);

/**
 * The highest staff role in a stored role string (Better Auth keeps several
 * roles as a comma-separated list). Null means not staff.
 */
export function staffRoleOf(stored: string | null | undefined): StaffRole | null {
  let best: StaffRole | null = null;
  for (const part of (stored ?? "").split(",")) {
    const role = part.trim();
    if (isStaffRole(role) && (!best || RANK[role] > RANK[best])) best = role;
  }
  return best;
}

/**
 * Every admin is also a reviewer (the rank order means an admin can do all a reviewer can), and a
 * superadmin is also an admin. Only admins and above may act on their own prompts; a reviewer
 * cannot review, take down, test or handle reports about their own prompts. The database repeats
 * this (`prompy_staff_may_decide_own`); this is for what the pages offer.
 */
export const mayActOnOwn = (role: StaffRole | null | undefined): boolean => role === "admin" || role === "superadmin";

/** The role as shown beside a person's name: what they are, and what that includes. */
export const ROLE_LABELS_FULL: Record<StaffRole, string> = {
  reviewer: "Reviewer",
  admin: "Admin (also a reviewer)",
  superadmin: "Superadmin (also an admin and a reviewer)",
};

export const atLeast = (role: StaffRole, minimum: StaffRole): boolean => RANK[role] >= RANK[minimum];
