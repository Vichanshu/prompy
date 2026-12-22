/**
 * Every action the admin website can perform, with the lowest role that may do
 * it and whether it needs a fresh emailed code (step-up). This table is the
 * single source of truth: server actions name one permission from here, the
 * navigation hides what a role cannot use, and `tests/unit/permissions.test.ts`
 * checks every action against every role. Adding an action means adding a row.
 *
 * Roles rank reviewer < admin < superadmin (lib/auth/roles.ts). The server is
 * the only gate; hiding a button is a convenience.
 */
import { atLeast, STAFF_ROLES, type StaffRole } from "./roles";

type Rule = { min: StaffRole; destructive: boolean; summary: string };

const rule = (min: StaffRole, destructive: boolean, summary: string): Rule => ({ min, destructive, summary });

export const PERMISSIONS = {
  // Everyone on the staff
  "overview.view": rule("reviewer", false, "See the overview"),
  "review.decide": rule("reviewer", false, "Approve, request changes or reject a submission"),
  "curation.review": rule("reviewer", false, "Review collected open-licence prompts: edit, accept, reject or mark for a second glance"),
  "prompt.read_text": rule("reviewer", false, "Read the full text of a submitted or reported prompt"),
  "prompt.view": rule("reviewer", false, "Prompt directory and prompt details"),
  "prompt.takedown": rule("reviewer", true, "Take a published prompt down, with a reason"),
  "report.resolve": rule("reviewer", false, "Dismiss or action a report"),
  "test.record": rule("reviewer", false, "Record a test run (Reviewed and Tested labels)"),
  "audit.own": rule("reviewer", false, "See their own audit entries"),
  // Admin and above
  "report.bulk_dismiss": rule("admin", false, "Dismiss open reports from one reporter in one step"),
  "prompt.restore": rule("admin", true, "Restore a staff takedown"),
  "user.view": rule("admin", false, "User directory and user details"),
  "user.view_network": rule("admin", false, "See IP addresses and user agents"),
  "user.ban": rule("admin", true, "Ban or unban a member"),
  "user.sign_out": rule("admin", true, "Sign a member out everywhere"),
  "user.set_official": rule("admin", true, "Mark an account as official"),
  "curation.publish": rule("admin", false, "Publish the accepted collected prompts to Prompy as an official account"),
  "taxonomy.manage": rule("admin", false, "Add and edit hubs, rename tags"),
  "taxonomy.delete": rule("admin", true, "Delete an unused hub or tag"),
  "search.operate": rule("admin", false, "Embedding status, logs, re-index prompts, retry failed and run now"),
  "search.force": rule("admin", true, "Re-index every prompt, or drop and re-embed (spends the daily budget)"),
  "jobs.view": rule("admin", false, "Cron run history and the background job queue"),
  "commerce.view": rule("admin", false, "Orders, payments, refunds and webhook logs"),
  "commerce.revoke": rule("admin", true, "Revoke an entitlement"),
  "analytics.view": rule("admin", false, "Analytics: sign-ups, publishing, reviews and stars over time"),
  "wallet.view": rule("admin", false, "Wallets, ledger entries, top-ups and withdrawal requests"),
  "withdrawal.act": rule("admin", true, "See payout details, approve, reject and mark a withdrawal paid"),
  "security.view": rule("admin", false, "Security signals, staff sign-in summary and active staff sessions"),
  "security.revoke_sessions": rule("admin", true, "Sign a staff member out everywhere: reviewers by an admin, admins only by the superadmin"),
  "audit.view_all": rule("admin", false, "The full audit log and staff sign-in events"),
  "audit.export": rule("admin", true, "Export the audit log to a CSV file"),
  "settings.view": rule("admin", false, "See the platform settings: limits on submissions, drafts, reports, stars and paid listing"),
  "settings.edit": rule("admin", true, "Change a platform setting, or put it back to its default"),
  // Superadmin only
  "staff.view": rule("superadmin", false, "See the staff list"),
  "staff.invite": rule("superadmin", true, "Invite someone as reviewer or admin"),
  "staff.set_role": rule("superadmin", true, "Change a staff member's role"),
  "staff.remove": rule("superadmin", true, "Take someone off the staff"),
  "staff.disable": rule("superadmin", true, "Switch a staff login off or on"),
  "staff.revoke_sessions": rule("superadmin", true, "Sign a staff member out everywhere"),
  "staff.reissue_invite": rule("superadmin", true, "Send a fresh invite to reset a login"),
} as const satisfies Record<string, Rule>;

export type Permission = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

/** Whether a role may do an action. An unknown action or role is refused. */
export function can(role: StaffRole | null | undefined, permission: Permission): boolean {
  if (!role || !(STAFF_ROLES as readonly string[]).includes(role)) return false;
  const entry = (PERMISSIONS as Record<string, Rule>)[permission];
  return !!entry && atLeast(role, entry.min);
}

/** Whether the action needs a code confirmed in the last 10 minutes. */
export function needsStepUp(permission: Permission): boolean {
  return PERMISSIONS[permission].destructive;
}

export const permissionsFor = (role: StaffRole): Permission[] => ALL_PERMISSIONS.filter((permission) => can(role, permission));
