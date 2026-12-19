/**
 * Security signals for the admin site (issue #57): the thresholds, the burst rule, who may
 * sign whom out, and the labels. Pure, so every rule is tested without a database. The numbers
 * are shown on the page so no signal hides how it was made. A signal is a hint for a person to
 * look at, never an automatic action.
 */
import type { StaffRole } from "../auth/roles";

/** A day with at least this many sign-ups, and at least BURST_FACTOR times the usual, is a burst. */
export const BURST_MIN = 10;
export const BURST_FACTOR = 3;
/** "The usual" is the median of the days before it. */
export const BURST_BASELINE_DAYS = 14;
export const SIGNUP_DAYS = 30;

/** This many different accounts opening sessions from one address within 24 hours. */
export const IP_CLUSTER_MIN = 5;
export const IP_CLUSTER_WINDOW_HOURS = 24;
export const IP_CLUSTER_LOOKBACK_DAYS = 7;

/** An account with this many active sessions. */
export const MANY_SESSIONS_MIN = 10;

/** Staff sign-in signals look at this many days. */
export const SIGN_IN_DAYS = 7;
export const FAILURES_MIN = 5;

/** A lockout alert is sent at most once per staff member in this many minutes. */
export const ALERT_COOLDOWN_MINUTES = 60;

export type DayCount = { day: string; count: number };

const median = (values: number[]): number => {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

/** The UTC days from `from` to `to` inclusive as YYYY-MM-DD. */
export function daysBetween(from: Date, to: Date): string[] {
  const out: string[] = [];
  const cursor = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()));
  const end = Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate());
  while (cursor.getTime() <= end) {
    out.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return out;
}

/**
 * Sign-ups for each of the last SIGNUP_DAYS days (today included, days without any as 0), each
 * with the usual number for that day and whether it is a burst. `counts` holds the days that
 * had sign-ups, going back at least BURST_BASELINE_DAYS before the first day shown.
 */
export function signupDays(counts: DayCount[], now: Date): (DayCount & { usual: number; burst: boolean })[] {
  const byDay = new Map(counts.map((c) => [c.day, c.count]));
  const start = new Date(now.getTime());
  start.setUTCDate(start.getUTCDate() - (SIGNUP_DAYS - 1));
  const earliest = new Date(start.getTime());
  earliest.setUTCDate(earliest.getUTCDate() - BURST_BASELINE_DAYS);
  const all = daysBetween(earliest, now).map((day) => ({ day, count: byDay.get(day) ?? 0 }));
  return all.slice(BURST_BASELINE_DAYS).map((entry, index) => {
    const before = all.slice(index, index + BURST_BASELINE_DAYS).map((c) => c.count);
    const usual = median(before);
    return { ...entry, usual, burst: entry.count >= BURST_MIN && entry.count >= BURST_FACTOR * Math.max(1, usual) };
  });
}

/** Whether a staff member's sessions can be ended by this actor: reviewers by admins, admins only by the superadmin, never the superadmin or yourself. */
export function canRevokeStaffSessions(actorRole: StaffRole | null | undefined, target: { role: string; isSelf: boolean }): boolean {
  if (!actorRole || target.isSelf) return false;
  if (target.role === "reviewer") return actorRole === "admin" || actorRole === "superadmin";
  if (target.role === "admin") return actorRole === "superadmin";
  return false;
}

export const ATTENTION_LABEL: Record<string, string> = {
  locked: "Login locked after repeated wrong passwords",
  many_failures: `${FAILURES_MIN} or more wrong passwords or codes`,
  new_ip: "Signed in from an address not seen in the 30 days before",
};
export const attentionLabel = (reason: string): string => (Object.hasOwn(ATTENTION_LABEL, reason) ? ATTENTION_LABEL[reason] : reason);

/** The sign-in event types the summary counts, in the order shown, with plain words. */
export const SIGN_IN_COLUMNS = [
  ["sign_in", "Signed in"],
  ["password_failed", "Wrong password"],
  ["code_failed", "Wrong code"],
  ["locked", "Lockouts"],
  ["rate_limited", "Too many attempts"],
  ["session_refused", "Session refused"],
  ["reset_done", "Password resets"],
] as const;

export const SECURITY_NOTICES = { signed_out: "Signed out everywhere. They sign in again with a code." } as const;

/** A staff role string from the database (never trusted): anything else is treated as no role. */
export const staffRoleOf = (value: string): "reviewer" | "admin" | "superadmin" | "none" =>
  value === "reviewer" || value === "admin" || value === "superadmin" ? value : "none";
