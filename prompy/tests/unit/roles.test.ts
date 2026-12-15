import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ADMIN_ROLES, hasPermission, parseRoles, ROLE_LABELS, ROLES } from "@/lib/auth/roles";

describe("roles", () => {
  it("knows the superadmin role", () => {
    assert.ok(ROLES.includes("superadmin"));
    assert.equal(ROLE_LABELS.superadmin, "Superadmin");
    assert.deepEqual(parseRoles("superadmin"), ["superadmin"]);
  });

  it("treats the superadmin as an admin for review and account management", () => {
    assert.ok(ADMIN_ROLES.includes("superadmin"));
    assert.ok(hasPermission("superadmin", { submission: ["review"] }));
    assert.ok(hasPermission("superadmin", { user: ["ban"] }));
  });

  it("keeps ordinary members and reviewers out of account management", () => {
    assert.ok(!hasPermission("user", { submission: ["review"] }));
    assert.ok(!hasPermission("reviewer", { user: ["ban"] }));
    assert.ok(hasPermission("reviewer", { submission: ["review"] }));
  });

  it("falls back to a member for an unknown role", () => {
    assert.deepEqual(parseRoles("owner"), ["user"]);
  });
});
