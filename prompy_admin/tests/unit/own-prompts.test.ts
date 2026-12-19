import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isOwnPromptEntry } from "@/lib/audit/own";
import { can, permissionsFor } from "@/lib/auth/permissions";
import { mayActOnOwn, ROLE_LABELS_FULL, STAFF_ROLES } from "@/lib/auth/roles";
import { ownReportsScope } from "@/lib/reports/scope";
import { availablePromptActions } from "@/lib/prompts/actions";

describe("every admin is also a reviewer; only admins act on their own prompts", () => {
  it("an admin and the superadmin can do everything a reviewer can", () => {
    const reviewer = new Set(permissionsFor("reviewer"));
    for (const role of ["admin", "superadmin"] as const) for (const permission of reviewer) assert.equal(can(role, permission), true, `${role} ${permission}`);
    assert.ok(permissionsFor("admin").length > reviewer.size, "and more");
  });
  it("only admin and superadmin may act on their own prompts", () => {
    assert.deepEqual(STAFF_ROLES.filter((role) => mayActOnOwn(role)), ["admin", "superadmin"]);
    assert.equal(mayActOnOwn(null), false);
    assert.equal(mayActOnOwn(undefined), false);
  });
  it("the role shown says what it includes", () => {
    assert.equal(ROLE_LABELS_FULL.reviewer, "Reviewer");
    assert.match(ROLE_LABELS_FULL.admin, /also a reviewer/);
    assert.match(ROLE_LABELS_FULL.superadmin, /admin and a reviewer/);
  });
  it("reports about their own prompts are hidden from a reviewer and shown to an admin", () => {
    assert.equal(ownReportsScope({ prompyUserId: "u1", role: "reviewer" }), "u1");
    assert.equal(ownReportsScope({ prompyUserId: "u1", role: "admin" }), null);
    assert.equal(ownReportsScope({ prompyUserId: "u1", role: "superadmin" }), null);
  });
  it("takedown and restore on their own prompt: offered to an admin, never to a reviewer", () => {
    const live = { promptId: "p", ownerId: "u1", status: "published", staffTakedown: false, visibility: "public", hasLiveVersion: true };
    const down = { ...live, status: "archived", staffTakedown: true };
    assert.deepEqual(availablePromptActions({ userId: "u1", role: "reviewer" }, live), { takedown: false, restore: false });
    assert.deepEqual(availablePromptActions({ userId: "u1", role: "admin" }, live), { takedown: true, restore: false });
    assert.deepEqual(availablePromptActions({ userId: "u1", role: "admin" }, down), { takedown: false, restore: true });
    assert.deepEqual(availablePromptActions({ userId: "u1", role: "superadmin" }, live), { takedown: true, restore: false });
  });
  it("an audit entry marked ownPrompt is recognised, anything else is not", () => {
    assert.equal(isOwnPromptEntry({ promptId: "p", ownPrompt: true }), true);
    assert.equal(isOwnPromptEntry({ ownPrompt: "yes" }), false);
    assert.equal(isOwnPromptEntry({}), false);
    assert.equal(isOwnPromptEntry(null), false);
    assert.equal(isOwnPromptEntry("ownPrompt"), false);
  });
});
