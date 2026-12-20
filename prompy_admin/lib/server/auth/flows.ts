import "server-only";

import { APIError } from "better-auth/api";

import { db } from "@/lib/db";

import { cookieName } from "../../auth/cookies";
import { clientIp, userAgentOf } from "../../auth/ip";
import { FAILURES_BEFORE_LOCK, GENERIC_SIGN_IN_ERROR, LIMITS, lockMinutes } from "../../auth/policy";
import { evaluateAccess, loadStaffAccess } from "./access";
import { alertAdminsOfLockout } from "./alerts";
import { staffAuth } from "./config";
import { runInBackground } from "../mail";
import { recordAuthEvent, type AuthEventInput } from "./events";
import { withinLimit } from "./rate-limit";

/**
 * The sign-in steps as plain functions (no Next.js request needed), so tests can
 * drive them directly. Each Server Action is a thin wrapper. They call Better
 * Auth's `auth.api` themselves, behind our own limits, lockout and event log:
 * there is no public /api/auth route on this site.
 */

export type StepResult =
  | { ok: true; setCookies: string[] }
  | { ok: false; error: string; /** The challenge is over: send the person back to the password step. */ restart?: boolean };

const TOO_MANY = "Too many attempts. Wait a few minutes and try again.";
const CODE_WRONG = "That code is wrong or has expired.";
const CODE_COOLDOWN = "Wait a minute before asking for another code.";
const CODE_LIMIT = "Too many codes were sent. Try again in an hour.";

const apiCode = (error: unknown): string | undefined =>
  error instanceof APIError ? ((error.body as { code?: string } | undefined)?.code ?? undefined) : undefined;

const cookieHeaderFrom = (setCookies: string[]): string =>
  setCookies.map((cookie) => cookie.split(";")[0]).join("; ");

const withCookie = (base: Headers, cookie: string): Headers => {
  const headers = new Headers(base);
  headers.set("cookie", cookie);
  return headers;
};

/** The work of a password check without its result, so unknown, locked and wrong take the same time. */
async function dummyPasswordWork(password: string): Promise<void> {
  const context = await staffAuth().$context;
  await context.password.hash(password);
}

/** Counts a wrong password and locks the login from the 5th in a row. */
async function registerPasswordFailure(adminUserId: string): Promise<number> {
  const updated = await db.adminUser.update({
    where: { id: adminUserId },
    data: { failedSignIns: { increment: 1 } },
    select: { failedSignIns: true },
  });
  const minutes = lockMinutes(updated.failedSignIns);
  if (minutes > 0) {
    await db.adminUser.update({
      where: { id: adminUserId },
      data: { lockedUntil: new Date(Date.now() + minutes * 60_000) },
    });
  }
  return minutes;
}

type WithHeaders<T> = { headers: Headers; response: T };
type Actor = { ip: string; userAgent: string };
const actorOf = (headers: Headers): Actor => ({ ip: clientIp(headers), userAgent: userAgentOf(headers) });

/** Step 1: email and password. On success a code has been emailed and the challenge cookie is returned. */
export async function startSignIn(input: { email: string; password: string; headers: Headers }): Promise<StepResult> {
  const { headers } = input;
  const email = input.email.trim().toLowerCase();
  const { ip, userAgent } = actorOf(headers);
  const log = (event: Omit<AuthEventInput, "email" | "ip" | "userAgent">) =>
    recordAuthEvent({ ...event, email, ip, userAgent });

  const ipOk = await withinLimit("signin-ip", ip, LIMITS.signInPerIp);
  const emailOk = await withinLimit("signin-email", email, LIMITS.signInPerEmail);
  if (!ipOk || !emailOk) {
    await log({ type: "rate_limited", reason: ipOk ? "email" : "ip" });
    await dummyPasswordWork(input.password);
    return { ok: false, error: TOO_MANY };
  }

  const user = await db.adminUser.findUnique({ where: { email } });
  const access = user ? await loadStaffAccess(user.id) : null;
  const locked = !!user?.lockedUntil && user.lockedUntil.getTime() > Date.now();
  if (!user || !access || user.disabledAt || locked) {
    await dummyPasswordWork(input.password);
    await log({
      type: locked ? "locked" : "password_failed",
      adminUserId: user?.id,
      reason: !user ? "unknown_login" : locked ? "locked" : user.disabledAt ? "disabled" : "not_staff",
    });
    return { ok: false, error: GENERIC_SIGN_IN_ERROR };
  }

  let signedIn: WithHeaders<{ twoFactorRedirect?: boolean; token?: string }>;
  try {
    signedIn = (await staffAuth().api.signInEmail({
      body: { email, password: input.password },
      headers,
      returnHeaders: true,
    })) as unknown as typeof signedIn;
  } catch (error) {
    if (!(error instanceof APIError)) throw error;
    const minutes = await registerPasswordFailure(user.id);
    const eventId = await log({ type: minutes > 0 ? "locked" : "password_failed", adminUserId: user.id, reason: minutes > 0 ? "too_many_failures" : "wrong_password" });
    // A new lock tells the other admins, if email is set up. It runs after the response and never changes the sign-in result.
    // It needs this lock's own event: without it the alert is skipped rather than risk a second email within the hour.
    if (minutes > 0 && eventId) runInBackground(alertAdminsOfLockout(user.id, eventId), "lockout alert");
    return { ok: false, error: GENERIC_SIGN_IN_ERROR };
  }

  const setCookies = signedIn.headers.getSetCookie();
  const response = signedIn.response;

  // A login with two-factor off would get a session from the password alone.
  // The database refuses to store one; if it ever happens, end the session and refuse.
  if (!response.twoFactorRedirect) {
    if (response.token) await db.adminSession.deleteMany({ where: { token: response.token } });
    await log({ type: "session_refused", adminUserId: user.id, reason: "no_second_factor" });
    return { ok: false, error: GENERIC_SIGN_IN_ERROR };
  }

  await log({ type: "password_ok", adminUserId: user.id });

  const sendable =
    (await withinLimit("code-cooldown", user.id, LIMITS.codeResendCooldown)) &&
    (await withinLimit("code-send", user.id, LIMITS.codeSendPerAccount));
  if (!sendable) {
    await log({ type: "rate_limited", adminUserId: user.id, reason: "code_send" });
    return { ok: false, error: CODE_COOLDOWN };
  }

  await staffAuth().api.sendTwoFactorOTP({ headers: withCookie(headers, cookieHeaderFrom(setCookies)) });
  await log({ type: "code_sent", adminUserId: user.id });
  return { ok: true, setCookies };
}

/** The challenge's person: read from the challenge cookie's record, to apply per-account limits. */
async function challengeUser(headers: Headers): Promise<{ userId: string; key: string } | null> {
  const jar = headers.get("cookie") ?? "";
  const name = cookieName("two_factor");
  const found = jar.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
  if (!found) return null;
  const raw = decodeURIComponent(found.slice(name.length + 1));
  const identifier = raw.slice(0, raw.lastIndexOf("."));
  if (!identifier) return null;
  // Only used to pick a limit key and the person: Better Auth verifies the signature itself.
  const record = await db.adminVerification.findFirst({ where: { identifier }, select: { value: true } });
  return record ? { userId: record.value, key: identifier } : null;
}

/** Asks for another code for the current challenge. */
export async function resendSignInCode(input: { headers: Headers }): Promise<StepResult> {
  const { headers } = input;
  const { ip, userAgent } = actorOf(headers);
  const challenge = await challengeUser(headers);
  if (!challenge) return { ok: false, error: "Your sign-in has expired. Start again.", restart: true };

  const allowed =
    (await withinLimit("code-ip", ip, LIMITS.codePerIp)) &&
    (await withinLimit("code-challenge", challenge.key, LIMITS.codeResendPerChallenge)) &&
    (await withinLimit("code-cooldown", challenge.userId, LIMITS.codeResendCooldown));
  if (!allowed) return { ok: false, error: CODE_COOLDOWN };
  if (!(await withinLimit("code-send", challenge.userId, LIMITS.codeSendPerAccount))) {
    await recordAuthEvent({ type: "rate_limited", adminUserId: challenge.userId, ip, userAgent, reason: "code_send" });
    return { ok: false, error: CODE_LIMIT };
  }

  try {
    await staffAuth().api.sendTwoFactorOTP({ headers });
  } catch (error) {
    if (apiCode(error)) return { ok: false, error: "Your sign-in has expired. Start again.", restart: true };
    throw error;
  }
  await recordAuthEvent({ type: "code_sent", adminUserId: challenge.userId, ip, userAgent, reason: "resend" });
  return { ok: true, setCookies: [] };
}

/** Step 2: the emailed code. On success the session cookie is returned. */
export async function finishSignIn(input: { code: string; headers: Headers }): Promise<StepResult> {
  const { headers } = input;
  const { ip, userAgent } = actorOf(headers);
  const challenge = await challengeUser(headers);

  if (!(await withinLimit("code-ip", ip, LIMITS.codePerIp))) {
    await recordAuthEvent({ type: "rate_limited", adminUserId: challenge?.userId, ip, userAgent, reason: "code_ip" });
    return { ok: false, error: TOO_MANY };
  }

  let verified: WithHeaders<{ token?: string }>;
  try {
    verified = (await staffAuth().api.verifyTwoFactorOTP({
      body: { code: input.code },
      headers,
      returnHeaders: true,
    })) as unknown as typeof verified;
  } catch (error) {
    const code = apiCode(error);
    if (!code) throw error;
    await recordAuthEvent({ type: "code_failed", adminUserId: challenge?.userId, ip, userAgent, reason: code.toLowerCase().slice(0, 60) });
    if (code === "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE") {
      return { ok: false, error: "Too many wrong codes. Sign in again to get a new one.", restart: true };
    }
    if (code === "ACCOUNT_TEMPORARILY_LOCKED") {
      return { ok: false, error: "Too many wrong codes. This login is locked for a while.", restart: true };
    }
    if (code === "INVALID_TWO_FACTOR_COOKIE") {
      return { ok: false, error: "Your sign-in has expired. Start again.", restart: true };
    }
    return { ok: false, error: CODE_WRONG };
  }

  const token = verified.response.token;
  const session = token ? await db.adminSession.findUnique({ where: { token } }) : null;
  if (!session) return { ok: false, error: GENERIC_SIGN_IN_ERROR, restart: true };

  // The role is checked again: it may have changed while the code was in the mail.
  const access = await loadStaffAccess(session.userId);
  if (!access) {
    await db.adminSession.deleteMany({ where: { id: session.id } });
    await recordAuthEvent({ type: "session_refused", adminUserId: session.userId, ip, userAgent, reason: "not_staff" });
    return { ok: false, error: GENERIC_SIGN_IN_ERROR, restart: true };
  }

  const now = new Date();
  await db.adminSession.update({ where: { id: session.id }, data: { stepUpAt: now, lastSeenAt: now } });
  await db.adminUser.update({
    where: { id: session.userId },
    data: { failedSignIns: 0, lockedUntil: null, lastSignInAt: now },
  });
  await recordAuthEvent({ type: "sign_in", adminUserId: session.userId, ip, userAgent });
  return { ok: true, setCookies: verified.headers.getSetCookie() };
}

/** Step-up: emails a fresh code to the signed-in person. */
export async function sendStepUpCode(input: { headers: Headers; adminUserId: string }): Promise<StepResult> {
  const { ip, userAgent } = actorOf(input.headers);
  const allowed =
    (await withinLimit("code-cooldown", input.adminUserId, LIMITS.codeResendCooldown)) &&
    (await withinLimit("code-send", input.adminUserId, LIMITS.codeSendPerAccount));
  if (!allowed) {
    await recordAuthEvent({ type: "rate_limited", adminUserId: input.adminUserId, ip, userAgent, reason: "code_send" });
    return { ok: false, error: CODE_COOLDOWN };
  }
  await staffAuth().api.sendTwoFactorOTP({ headers: input.headers });
  await recordAuthEvent({ type: "code_sent", adminUserId: input.adminUserId, ip, userAgent, reason: "step_up" });
  return { ok: true, setCookies: [] };
}

/** Step-up: checks the code and stamps the session, so risky actions work for the next 10 minutes. */
export async function confirmStepUp(input: { headers: Headers; adminUserId: string; sessionId: string; code: string }): Promise<StepResult> {
  const { ip, userAgent } = actorOf(input.headers);
  if (!(await withinLimit("code-ip", ip, LIMITS.codePerIp))) return { ok: false, error: TOO_MANY };
  try {
    await staffAuth().api.verifyTwoFactorOTP({ body: { code: input.code }, headers: input.headers });
  } catch (error) {
    const code = apiCode(error);
    if (!code) throw error;
    await recordAuthEvent({ type: "step_up_failed", adminUserId: input.adminUserId, ip, userAgent, reason: code.toLowerCase().slice(0, 60) });
    return { ok: false, error: CODE_WRONG };
  }
  await db.adminSession.updateMany({ where: { id: input.sessionId }, data: { stepUpAt: new Date() } });
  await recordAuthEvent({ type: "step_up_ok", adminUserId: input.adminUserId, ip, userAgent });
  return { ok: true, setCookies: [] };
}

/** Ends the current session (the cookie is cleared by Better Auth). */
export async function endSession(input: { headers: Headers; adminUserId: string }): Promise<void> {
  const { ip, userAgent } = actorOf(input.headers);
  try {
    await staffAuth().api.signOut({ headers: input.headers });
  } finally {
    await recordAuthEvent({ type: "sign_out", adminUserId: input.adminUserId, ip, userAgent });
  }
}

export { FAILURES_BEFORE_LOCK, evaluateAccess };
