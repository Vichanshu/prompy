import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ALL_PERMISSIONS, can, needsStepUp, PERMISSIONS, permissionsFor, type Permission } from "@/lib/auth/permissions";
import { STAFF_ROLES, type StaffRole } from "@/lib/auth/roles";

/** The matrix written out by hand, so a mistake in the table cannot hide behind the code that reads it. */
const EXPECTED: Record<Permission, StaffRole[]> = {
  "overview.view": ["reviewer", "admin", "superadmin"],
  "review.decide": ["reviewer", "admin", "superadmin"],
  "curation.review": ["reviewer", "admin", "superadmin"],
  "curation.publish": ["admin", "superadmin"],
  "prompt.view": ["reviewer", "admin", "superadmin"],
  "prompt.read_text": ["reviewer", "admin", "superadmin"],
  "prompt.takedown": ["reviewer", "admin", "superadmin"],
  "report.resolve": ["reviewer", "admin", "superadmin"],
  "test.record": ["reviewer", "admin", "superadmin"],
  "audit.own": ["reviewer", "admin", "superadmin"],
  "prompt.restore": ["admin", "superadmin"],
  "search.force": ["admin", "superadmin"],
  "jobs.view": ["admin", "superadmin"],
  "report.bulk_dismiss": ["admin", "superadmin"],
  "taxonomy.delete": ["admin", "superadmin"],
  "user.view": ["admin", "superadmin"],
  "user.view_network": ["admin", "superadmin"],
  "user.ban": ["admin", "superadmin"],
  "user.sign_out": ["admin", "superadmin"],
  "user.set_official": ["admin", "superadmin"],
  "taxonomy.manage": ["admin", "superadmin"],
  "search.operate": ["admin", "superadmin"],
  "commerce.view": ["admin", "superadmin"],
  "commerce.revoke": ["admin", "superadmin"],
  "analytics.view": ["admin", "superadmin"],
  "wallet.view": ["admin", "superadmin"],
  "withdrawal.act": ["admin", "superadmin"],
  "security.view": ["admin", "superadmin"],
  "security.revoke_sessions": ["admin", "superadmin"],
  "audit.view_all": ["admin", "superadmin"],
  "audit.export": ["admin", "superadmin"],
  "settings.view": ["admin", "superadmin"],
  "settings.edit": ["admin", "superadmin"],
  "staff.view": ["superadmin"],
  "staff.invite": ["superadmin"],
  "staff.set_role": ["superadmin"],
  "staff.remove": ["superadmin"],
  "staff.disable": ["superadmin"],
  "staff.revoke_sessions": ["superadmin"],
  "staff.reissue_invite": ["superadmin"],
};

describe("permission matrix", () => {
  it("lists exactly the same actions as the expected matrix", () => {
    assert.deepEqual([...ALL_PERMISSIONS].sort(), Object.keys(EXPECTED).sort());
  });

  for (const permission of Object.keys(EXPECTED) as Permission[]) {
    for (const role of STAFF_ROLES) {
      const allowed = EXPECTED[permission].includes(role);
      it(`${allowed ? "allows" : "refuses"} ${role} for ${permission}`, () => {
        assert.equal(can(role, permission), allowed);
      });
    }
  }

  it("refuses everything without a staff role", () => {
    for (const role of [null, undefined, "", "user", "owner", "ADMIN", "admin,user"]) {
      for (const permission of ALL_PERMISSIONS) assert.equal(can(role as StaffRole, permission), false, `${role} ${permission}`);
    }
  });

  it("refuses an action that is not in the table", () => {
    assert.equal(can("superadmin", "made.up" as Permission), false);
  });

  it("never gives a lower role anything a higher role lacks", () => {
    for (const permission of ALL_PERMISSIONS) {
      if (can("reviewer", permission)) assert.ok(can("admin", permission));
      if (can("admin", permission)) assert.ok(can("superadmin", permission));
    }
  });

  it("keeps staff management with the superadmin alone", () => {
    for (const permission of ALL_PERMISSIONS.filter((name) => name.startsWith("staff."))) {
      assert.deepEqual(STAFF_ROLES.filter((role) => can(role, permission)), ["superadmin"]);
    }
  });

  it("makes every action that changes people, money or the live site need a fresh code", () => {
    for (const permission of ["prompt.takedown", "prompt.restore", "user.ban", "user.sign_out", "commerce.revoke", "security.revoke_sessions", "audit.export", "staff.invite", "staff.set_role", "staff.remove", "staff.disable", "staff.revoke_sessions", "staff.reissue_invite", "settings.edit"] as Permission[]) {
      assert.equal(needsStepUp(permission), true, permission);
    }
    for (const permission of ["overview.view", "review.decide", "staff.view", "audit.view_all", "settings.view"] as Permission[]) {
      assert.equal(needsStepUp(permission), false, permission);
    }
  });

  it("describes every action", () => {
    for (const entry of Object.values(PERMISSIONS)) assert.ok(entry.summary.length > 5);
  });

  it("lists what each role can do", () => {
    assert.equal(permissionsFor("reviewer").length, 9);
    assert.ok(permissionsFor("superadmin").length === ALL_PERMISSIONS.length);
  });
});
