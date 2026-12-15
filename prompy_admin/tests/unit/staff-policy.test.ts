import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  FAILURES_BEFORE_LOCK, LIMITS, lockMinutes, overLimit, sessionState, stepUpFresh, touchDue,
  SESSION_IDLE_SECONDS, SESSION_MAX_SECONDS, STEP_UP_SECONDS,
} from "@/lib/auth/policy";

const at = (iso: string) => new Date(iso);

describe("lockout", () => {
  it("does not lock before the fifth wrong password", () => {
    for (let n = 0; n < FAILURES_BEFORE_LOCK; n++) assert.equal(lockMinutes(n), 0);
  });
  it("locks 15 minutes at the fifth and doubles after that, up to a day", () => {
    assert.deepEqual([5, 6, 7, 8].map(lockMinutes), [15, 30, 60, 120]);
    assert.equal(lockMinutes(50), 24 * 60);
  });
  it("ignores nonsense", () => {
    assert.equal(lockMinutes(Number.NaN), 0);
    assert.equal(lockMinutes(-3), 0);
  });
});

describe("session timing", () => {
  const base = at("2026-12-15T10:00:00Z");
  const session = (over: Partial<{ createdAt: Date; lastSeenAt: Date; expiresAt: Date }> = {}) => ({
    createdAt: base,
    lastSeenAt: base,
    expiresAt: new Date(base.getTime() + SESSION_MAX_SECONDS * 1000),
    ...over,
  });
  it("is fine within the idle and absolute limits", () => {
    assert.equal(sessionState(new Date(base.getTime() + 60_000), session()), "ok");
  });
  it("goes idle after 30 minutes without a request", () => {
    const now = new Date(base.getTime() + SESSION_IDLE_SECONDS * 1000);
    assert.equal(sessionState(now, session()), "idle");
  });
  it("expires 8 hours after sign-in however active", () => {
    const now = new Date(base.getTime() + SESSION_MAX_SECONDS * 1000);
    assert.equal(sessionState(now, session({ lastSeenAt: new Date(now.getTime() - 1000) })), "expired");
  });
  it("expires when the stored expiry has passed", () => {
    assert.equal(sessionState(base, session({ expiresAt: new Date(base.getTime() - 1) })), "expired");
  });
  it("writes last-seen at most once a minute", () => {
    assert.equal(touchDue(new Date(base.getTime() + 30_000), base), false);
    assert.equal(touchDue(new Date(base.getTime() + 60_000), base), true);
  });
});

describe("step-up", () => {
  const now = at("2026-12-15T10:00:00Z");
  it("needs a code confirmed in the last 10 minutes", () => {
    assert.equal(stepUpFresh(now, new Date(now.getTime() - (STEP_UP_SECONDS - 1) * 1000)), true);
    assert.equal(stepUpFresh(now, new Date(now.getTime() - STEP_UP_SECONDS * 1000)), false);
    assert.equal(stepUpFresh(now, null), false);
    assert.equal(stepUpFresh(now, undefined), false);
  });
});

describe("limits", () => {
  it("counts the request that goes over, not the one at the limit", () => {
    const limit = LIMITS.signInPerIp;
    assert.equal(overLimit(limit.max, limit), false);
    assert.equal(overLimit(limit.max + 1, limit), true);
  });
  it("allows one code per minute and five an hour per account", () => {
    assert.deepEqual(LIMITS.codeResendCooldown, { max: 1, windowSeconds: 60 });
    assert.deepEqual(LIMITS.codeSendPerAccount, { max: 5, windowSeconds: 3600 });
  });
});
