/**
 * Staff sign-in rules in one place. Pure values and functions, so tests can
 * check them without a database. Anything here that changes also changes
 * context/security.md ("Admin website sign-in").
 */

export const SESSION_MAX_SECONDS = 8 * 60 * 60; // absolute: 8 hours from sign-in
export const SESSION_IDLE_SECONDS = 30 * 60; // refused after 30 minutes without a request
export const STEP_UP_SECONDS = 10 * 60; // a fresh emailed code within 10 minutes for risky actions
export const LAST_SEEN_TOUCH_SECONDS = 60; // write "last seen" at most once a minute

export const OTP = {
  digits: 6,
  /** Minutes a code is valid. */
  minutes: 5,
  /** Wrong codes allowed per challenge before it is dead. */
  wrongCodesPerChallenge: 5,
  /** Wrong codes in a row, across challenges, before the account locks. */
  accountLockAfter: 10,
  accountLockSeconds: 15 * 60,
} as const;

export const PASSWORD = { min: 12, max: 128 } as const;
export const INVITE_TTL_HOURS = 24;
export const RESET_TTL_MINUTES = 60;

/** Consecutive wrong passwords before the account locks. */
export const FAILURES_BEFORE_LOCK = 5;
const BASE_LOCK_MINUTES = 15;
const MAX_LOCK_MINUTES = 24 * 60;

/**
 * Minutes an account stays locked after its n-th consecutive wrong password:
 * none below 5, then 15, 30, 60 ... up to a day. The counter resets only when
 * the person completes a sign-in or sets a new password.
 */
export function lockMinutes(failures: number): number {
  if (!Number.isFinite(failures) || failures < FAILURES_BEFORE_LOCK) return 0;
  return Math.min(BASE_LOCK_MINUTES * 2 ** (failures - FAILURES_BEFORE_LOCK), MAX_LOCK_MINUTES);
}

export type Limit = { max: number; windowSeconds: number };

/** Fixed-window limits kept in admin_rate_limit. */
export const LIMITS = {
  signInPerIp: { max: 20, windowSeconds: 10 * 60 },
  signInPerEmail: { max: 10, windowSeconds: 10 * 60 },
  codePerIp: { max: 30, windowSeconds: 10 * 60 },
  codeSendPerAccount: { max: 5, windowSeconds: 60 * 60 },
  codeResendCooldown: { max: 1, windowSeconds: 60 },
  codeResendPerChallenge: { max: 5, windowSeconds: 10 * 60 },
  forgotPerIp: { max: 5, windowSeconds: 60 * 60 },
  forgotPerEmail: { max: 3, windowSeconds: 60 * 60 },
  linkPerIp: { max: 20, windowSeconds: 10 * 60 },
} as const satisfies Record<string, Limit>;

/** Writes one staff member may make per minute through adminAction. */
export const LIMITS_WRITE: Limit = { max: 30, windowSeconds: 60 };
/** "Run now" asks the main app to spend up to about 45 seconds of work, so it is limited to one a minute. */
export const LIMITS_RUN_NOW: Limit = { max: 1, windowSeconds: 60 };

export type SessionState = "ok" | "idle" | "expired";

export function sessionState(
  now: Date,
  session: { createdAt: Date; lastSeenAt: Date; expiresAt: Date },
): SessionState {
  const at = now.getTime();
  if (session.expiresAt.getTime() <= at) return "expired";
  if (at - session.createdAt.getTime() >= SESSION_MAX_SECONDS * 1000) return "expired";
  if (at - session.lastSeenAt.getTime() >= SESSION_IDLE_SECONDS * 1000) return "idle";
  return "ok";
}

export function stepUpFresh(now: Date, stepUpAt: Date | null | undefined): boolean {
  return !!stepUpAt && now.getTime() - stepUpAt.getTime() < STEP_UP_SECONDS * 1000;
}

export function touchDue(now: Date, lastSeenAt: Date): boolean {
  return now.getTime() - lastSeenAt.getTime() >= LAST_SEEN_TOUCH_SECONDS * 1000;
}

/** True once a fixed window has used up its allowance. */
export function overLimit(count: number, limit: Limit): boolean {
  return count > limit.max;
}

/** The one message for every failed password step, so nothing says which part was wrong. */
export const GENERIC_SIGN_IN_ERROR =
  "That email and password do not match, or sign-in is not available for this login right now.";
