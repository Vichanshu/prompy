/**
 * The member actions (ban, unban, sign out everywhere, official flag): form
 * schemas, how long a ban lasts, who may act on whom, and the fixed messages
 * for the errors the database functions raise. Pure, so it is tested without a
 * database. The database repeats every rule; this only keeps buttons honest.
 */
import { z } from "zod";

import type { StaffRole } from "../auth/roles";

export const REASON_MAX = 500;
export const MAX_BAN_DAYS = 366;

const target = z.string().trim().min(1).max(64);
const reason = z.string().trim().min(1).max(REASON_MAX);
const optionalNote = z.string().trim().max(REASON_MAX).optional().default("");

export const DURATIONS = ["permanent", "1", "7", "30", "date"] as const;
export type Duration = (typeof DURATIONS)[number];

/** Banning is final enough to need the box ticked on the confirm page. */
export const banSchema = z.strictObject({
  target,
  reason,
  duration: z.enum(DURATIONS),
  until: z.string().max(10).optional().default(""),
  confirm: z.literal("yes"),
});
/** `banVersion` is the ban the confirm page showed; a ban replaced since is refused as stale. */
export const unbanSchema = z.strictObject({ target, note: optionalNote, banVersion: z.string().regex(/^[0-9a-f]{32}$/) });
export const signOutSchema = z.strictObject({ target, reason: optionalNote, confirm: z.literal("yes") });
export const officialSchema = z.strictObject({ target, official: z.enum(["true", "false"]) });

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * When a ban ends: null for a permanent one, a date for the rest, or an error
 * key. A chosen day includes that whole day (UTC). It must be in the future and
 * within a year; the database enforces the same.
 */
export function resolveExpiry(duration: Duration, until: string, now: Date): { expires: Date | null } | { error: "user_bad_expiry" } {
  if (duration === "permanent") return { expires: null };
  let expires: Date;
  if (duration === "date") {
    if (!DAY.test(until)) return { error: "user_bad_expiry" };
    const start = new Date(`${until}T00:00:00.000Z`);
    if (Number.isNaN(start.getTime()) || start.toISOString().slice(0, 10) !== until) return { error: "user_bad_expiry" };
    expires = new Date(start.getTime() + 86_400_000);
  } else {
    expires = new Date(now.getTime() + Number(duration) * 86_400_000);
  }
  if (expires.getTime() <= now.getTime() || expires.getTime() > now.getTime() + MAX_BAN_DAYS * 86_400_000) return { error: "user_bad_expiry" };
  return { expires };
}

export type TargetView = { userId: string; role: string; banned: boolean; bannedNow: boolean; hasProfile: boolean; isOfficial: boolean };
export type Available = { ban: boolean; unban: boolean; signOut: boolean; setOfficial: boolean };

const rolesOf = (stored: string) => stored.split(",").map((part) => part.trim()).filter(Boolean);

/** Which buttons to show. Admins act on members; only the superadmin acts on staff; nobody acts on themselves or the superadmin. */
export function availableActions(actor: { userId: string; role: StaffRole | null }, target: TargetView): Available {
  const none = { ban: false, unban: false, signOut: false, setOfficial: false };
  if (actor.role !== "admin" && actor.role !== "superadmin") return none;
  if (actor.userId === target.userId) return none;
  const roles = rolesOf(target.role);
  const isStaff = roles.includes("reviewer") || roles.includes("admin");
  const mayActOn = !roles.includes("superadmin") && (!isStaff || actor.role === "superadmin");
  return {
    ban: mayActOn && !target.bannedNow,
    unban: mayActOn && target.banned,
    signOut: mayActOn,
    setOfficial: target.hasProfile,
  };
}

export const USER_ERRORS = {
  account_not_found: "That account no longer exists.",
  user_self: "You cannot do this to your own account.",
  user_superadmin_fixed: "The superadmin account cannot be banned or signed out here.",
  user_staff_target: "Only the superadmin can do this to a staff account.",
  user_already_banned: "This account is already banned. The page has been reloaded.",
  user_not_banned: "This account is not banned. The page has been reloaded.",
  user_ban_changed: "The ban was changed by someone else since you opened this page. It has been reloaded, so check it and try again.",
  user_reason_required: "A reason is required.",
  user_reason_too_long: `Reasons and notes can be at most ${REASON_MAX} characters.`,
  user_bad_expiry: "Choose an end date in the future, within a year, or a permanent ban.",
  user_no_profile: "This account has no public profile yet.",
  user_unchanged: "That is already how it is set.",
} as const;
export type UserErrorKey = keyof typeof USER_ERRORS;

const CODES: [string, UserErrorKey][] = [
  ["prompy_user_self", "user_self"],
  ["prompy_user_superadmin_fixed", "user_superadmin_fixed"],
  ["prompy_user_staff_target", "user_staff_target"],
  ["prompy_user_already_banned", "user_already_banned"],
  ["prompy_user_not_banned", "user_not_banned"],
  ["prompy_user_ban_changed", "user_ban_changed"],
  ["prompy_user_reason_required", "user_reason_required"],
  ["prompy_user_reason_too_long", "user_reason_too_long"],
  ["prompy_user_bad_expiry", "user_bad_expiry"],
  ["prompy_user_no_profile", "user_no_profile"],
  ["prompy_user_unchanged", "user_unchanged"],
  ["prompy_admin_not_found", "account_not_found"],
];

/** Maps a database error to a fixed key, or null when it is not one of these. */
export function userErrorKey(error: unknown): UserErrorKey | null {
  const text = error instanceof Error ? error.message : String(error);
  for (const [code, key] of CODES) if (text.includes(code)) return key;
  return null;
}

export const USER_NOTICES = {
  banned: "Banned. Their sessions ended and their prompts are unlisted while the ban lasts.",
  unbanned: "Unbanned. They can sign in again.",
  signed_out: "Signed out everywhere.",
  official_on: "Marked as an official account.",
  official_off: "No longer marked as an official account.",
} as const;
