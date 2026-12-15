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

export const atLeast = (role: StaffRole, minimum: StaffRole): boolean => RANK[role] >= RANK[minimum];
