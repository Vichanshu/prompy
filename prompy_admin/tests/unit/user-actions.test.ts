import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { messageFor } from "@/lib/review/decision";
import { availableActions, banSchema, officialSchema, REASON_MAX, resolveExpiry, signOutSchema, unbanSchema, USER_ERRORS, USER_NOTICES, userErrorKey, type TargetView } from "@/lib/users/actions";

const NOW = new Date("2026-12-16T10:00:00.000Z");
const member: TargetView = { userId: "m1", role: "user", banned: false, bannedNow: false, hasProfile: true, isOfficial: false };

describe("how long a ban lasts", () => {
  it("is permanent, a number of days, or until the end of a chosen day", () => {
    assert.deepEqual(resolveExpiry("permanent", "", NOW), { expires: null });
    assert.deepEqual(resolveExpiry("7", "", NOW), { expires: new Date("2026-12-23T10:00:00.000Z") });
    assert.deepEqual(resolveExpiry("date", "2026-12-20", NOW), { expires: new Date("2026-12-21T00:00:00.000Z") });
  });
  it("refuses the past, today before now, more than a year, and bad dates", () => {
    assert.deepEqual(resolveExpiry("date", "2026-12-15", NOW), { error: "user_bad_expiry" });
    assert.deepEqual(resolveExpiry("date", "2028-01-01", NOW), { error: "user_bad_expiry" });
    assert.deepEqual(resolveExpiry("date", "2026-02-30", NOW), { error: "user_bad_expiry" });
    assert.deepEqual(resolveExpiry("date", "", NOW), { error: "user_bad_expiry" });
    assert.deepEqual(resolveExpiry("date", "tomorrow", NOW), { error: "user_bad_expiry" });
    assert.ok("expires" in resolveExpiry("date", "2027-12-16", NOW), "a year ahead is allowed");
  });
});

describe("form schemas", () => {
  const ok = { target: "u1", reason: "Spam", duration: "7", confirm: "yes" };
  it("ban needs a reason, a known duration and the confirmation", () => {
    assert.ok(banSchema.safeParse(ok).success);
    assert.equal(banSchema.safeParse({ ...ok, reason: "   " }).success, false);
    assert.equal(banSchema.safeParse({ ...ok, reason: "x".repeat(REASON_MAX + 1) }).success, false);
    assert.equal(banSchema.safeParse({ ...ok, duration: "forever" }).success, false);
    assert.equal(banSchema.safeParse({ ...ok, confirm: "no" }).success, false);
    assert.equal(banSchema.safeParse({ ...ok, actor: "someone-else" }).success, false, "the actor is never taken from the form");
  });
  it("unban, sign-out and official are strict too", () => {
    const version = "0123456789abcdef0123456789abcdef";
    assert.ok(unbanSchema.safeParse({ target: "u1", banVersion: version }).success);
    assert.equal(unbanSchema.safeParse({ target: "u1" }).success, false, "the ban that was shown is required");
    assert.equal(unbanSchema.safeParse({ target: "u1", banVersion: "not-a-hash" }).success, false);
    assert.equal(unbanSchema.safeParse({ target: "u1", banVersion: version, note: "x".repeat(REASON_MAX + 1) }).success, false);
    assert.equal(signOutSchema.safeParse({ target: "u1" }).success, false, "needs the confirmation");
    assert.ok(signOutSchema.safeParse({ target: "u1", confirm: "yes" }).success);
    assert.ok(officialSchema.safeParse({ target: "u1", official: "true" }).success);
    assert.equal(officialSchema.safeParse({ target: "u1", official: "maybe" }).success, false);
    assert.equal(officialSchema.safeParse({ target: "", official: "true" }).success, false);
  });
});

describe("which buttons show", () => {
  const admin = { userId: "a1", role: "admin" as const };
  const superadmin = { userId: "s1", role: "superadmin" as const };
  it("an admin can act on a member, and unban only when banned", () => {
    assert.deepEqual(availableActions(admin, member), { ban: true, unban: false, signOut: true, setOfficial: true });
    assert.deepEqual(availableActions(admin, { ...member, banned: true, bannedNow: true }), { ban: false, unban: true, signOut: true, setOfficial: true });
    assert.equal(availableActions(admin, { ...member, banned: true, bannedNow: false }).ban, true, "an expired ban can be replaced");
    assert.equal(availableActions(admin, { ...member, banned: true, bannedNow: false }).unban, true, "and cleared");
  });
  it("nobody acts on themselves or the superadmin", () => {
    assert.deepEqual(availableActions(admin, { ...member, userId: "a1" }), { ban: false, unban: false, signOut: false, setOfficial: false });
    for (const actor of [admin, superadmin]) {
      const result = availableActions(actor, { ...member, userId: "s2", role: "superadmin" });
      assert.deepEqual([result.ban, result.unban, result.signOut], [false, false, false]);
    }
  });
  it("only the superadmin acts on staff", () => {
    for (const role of ["reviewer", "admin", "reviewer,admin"]) {
      assert.equal(availableActions(admin, { ...member, role }).ban, false, role);
      assert.equal(availableActions(superadmin, { ...member, role }).ban, true, role);
    }
  });
  it("a reviewer or member gets nothing", () => {
    for (const role of ["reviewer", null] as const) assert.deepEqual(availableActions({ userId: "r1", role }, member), { ban: false, unban: false, signOut: false, setOfficial: false });
  });
  it("the official mark needs a profile", () => {
    assert.equal(availableActions(admin, { ...member, hasProfile: false }).setOfficial, false);
  });
});

describe("errors and notices", () => {
  it("maps every database error to a fixed key and a message", () => {
    for (const [code, key] of [["prompy_user_self", "user_self"], ["prompy_user_superadmin_fixed", "user_superadmin_fixed"], ["prompy_user_staff_target", "user_staff_target"], ["prompy_user_already_banned", "user_already_banned"], ["prompy_user_not_banned", "user_not_banned"], ["prompy_user_ban_changed", "user_ban_changed"], ["prompy_user_reason_required", "user_reason_required"], ["prompy_user_reason_too_long", "user_reason_too_long"], ["prompy_user_bad_expiry", "user_bad_expiry"], ["prompy_user_no_profile", "user_no_profile"], ["prompy_user_unchanged", "user_unchanged"], ["prompy_admin_not_found", "account_not_found"]] as const) {
      assert.equal(userErrorKey(new Error(`ERROR: ${code}`)), key);
      assert.ok(USER_ERRORS[key].length > 5);
    }
    assert.equal(userErrorKey(new Error("something else")), null);
  });
  it("looks messages up by their own keys only", () => {
    assert.equal(messageFor("__proto__", USER_NOTICES), undefined);
    assert.equal(messageFor("banned", USER_NOTICES), USER_NOTICES.banned);
    assert.equal(messageFor("constructor", USER_ERRORS), undefined);
  });
});
