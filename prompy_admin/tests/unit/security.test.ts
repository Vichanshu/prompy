import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { lockoutEmail } from "@/lib/auth/email-templates";
import { can } from "@/lib/auth/permissions";
import { navFor } from "@/lib/nav";
import { isAlertRecipient, lockoutAlertDecision } from "@/lib/security/alerts";
import {
  ALERT_COOLDOWN_MINUTES, attentionLabel, BURST_BASELINE_DAYS, BURST_FACTOR, BURST_MIN, canRevokeStaffSessions, daysBetween, IP_CLUSTER_MIN, MANY_SESSIONS_MIN,
  signupDays, SIGNUP_DAYS, staffRoleOf,
} from "@/lib/security/rules";

const NOW = new Date("2026-12-18T10:00:00.000Z");
const day = (back: number) => new Date(NOW.getTime() - back * 86_400_000).toISOString().slice(0, 10);

describe("the numbers", () => {
  it("are the ones the page prints", () => {
    assert.deepEqual([BURST_MIN, BURST_FACTOR, BURST_BASELINE_DAYS, SIGNUP_DAYS], [10, 3, 14, 30]);
    assert.deepEqual([IP_CLUSTER_MIN, MANY_SESSIONS_MIN, ALERT_COOLDOWN_MINUTES], [5, 10, 60]);
  });
});

describe("days", () => {
  it("counts UTC days inclusive and survives month ends", () => {
    assert.deepEqual(daysBetween(new Date("2026-12-30T23:00:00Z"), new Date("2027-01-02T01:00:00Z")), ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
    assert.deepEqual(daysBetween(NOW, NOW), ["2026-12-18"]);
  });
});

describe("sign-up bursts", () => {
  it("shows every one of the last 30 days, zero where nothing happened, today last", () => {
    const days = signupDays([], NOW);
    assert.equal(days.length, SIGNUP_DAYS);
    assert.equal(days.at(-1)?.day, day(0));
    assert.equal(days[0].day, day(SIGNUP_DAYS - 1));
    assert.ok(days.every((d) => d.count === 0 && !d.burst));
  });
  it("flags a day of at least 10 that is at least 3 times the usual, and not one just under either line", () => {
    const quiet = Array.from({ length: 14 }, (_, i) => ({ day: day(i + 4), count: 2 })); // usual 2: needs 10 (3 x 2 = 6 is under the minimum)
    const flagged = (count: number, extra: { day: string; count: number }[] = quiet) => signupDays([...extra, { day: day(3), count }], NOW).find((d) => d.day === day(3))!;
    assert.equal(flagged(10).burst, true);
    assert.equal(flagged(9).burst, false, "under the minimum");
    const busy = Array.from({ length: 14 }, (_, i) => ({ day: day(i + 4), count: 5 })); // usual 5: needs 15
    assert.equal(flagged(14, busy).burst, false, "under 3 times the usual");
    assert.equal(flagged(15, busy).burst, true);
    assert.equal(flagged(10, busy).usual, 5);
  });
  it("uses the median, so one earlier spike does not hide the next", () => {
    const history = [{ day: day(10), count: 200 }];
    const d = signupDays([...history, { day: day(3), count: 12 }], NOW);
    assert.equal(d.find((x) => x.day === day(3))?.burst, true);
    assert.equal(d.find((x) => x.day === day(10))?.burst, true, "the spike itself is a burst");
  });
  it("treats a zero usual as 1, so ten sign-ups after nothing is a burst", () => {
    const d = signupDays([{ day: day(0), count: 10 }], NOW);
    assert.equal(d.at(-1)?.burst, true);
    assert.equal(d.at(-1)?.usual, 0);
  });
});

describe("who may sign whom out", () => {
  it("follows the hierarchy: admins reviewers, the superadmin admins, never the superadmin or yourself", () => {
    const can_ = (actor: string, role: string, isSelf = false) => canRevokeStaffSessions(actor as never, { role, isSelf });
    assert.equal(can_("admin", "reviewer"), true);
    assert.equal(can_("admin", "admin"), false);
    assert.equal(can_("admin", "superadmin"), false);
    assert.equal(can_("superadmin", "reviewer"), true);
    assert.equal(can_("superadmin", "admin"), true);
    assert.equal(can_("superadmin", "superadmin"), false);
    assert.equal(can_("reviewer", "reviewer"), false);
    assert.equal(can_("admin", "reviewer", true), false);
    assert.equal(can_("superadmin", "admin", true), false);
    assert.equal(can_("admin", "none"), false);
    assert.equal(canRevokeStaffSessions(null, { role: "reviewer", isSelf: false }), false);
    assert.equal(canRevokeStaffSessions(undefined, { role: "reviewer", isSelf: false }), false);
  });
  it("reads a stored role as one of the known ones or none", () => {
    assert.equal(staffRoleOf("admin"), "admin");
    assert.equal(staffRoleOf("reviewer"), "reviewer");
    assert.equal(staffRoleOf("superadmin"), "superadmin");
    assert.equal(staffRoleOf("admin,superadmin"), "none");
    assert.equal(staffRoleOf("constructor"), "none");
  });
  it("is an admin-only page with a step-up revoke", () => {
    assert.equal(can("admin", "security.view"), true);
    assert.equal(can("reviewer", "security.view"), false);
    assert.equal(can("reviewer", "security.revoke_sessions"), false);
    assert.ok(navFor("admin").some((item) => item.href === "/security"));
    assert.ok(!navFor("reviewer").some((item) => item.href === "/security"));
  });
});

describe("attention labels", () => {
  it("name each reason and show an unknown one as it is", () => {
    assert.match(attentionLabel("locked"), /locked/i);
    assert.match(attentionLabel("many_failures"), /5 or more/);
    assert.match(attentionLabel("new_ip"), /address/);
    assert.equal(attentionLabel("something"), "something");
    assert.equal(attentionLabel("constructor"), "constructor");
  });
});

describe("the lockout alert", () => {
  it("sends only when email is configured and this is the first lock in the hour", () => {
    assert.equal(lockoutAlertDecision({ configured: false, recentLockStarts: 1 }), "not_configured");
    assert.equal(lockoutAlertDecision({ configured: true, recentLockStarts: 1 }), "send");
    assert.equal(lockoutAlertDecision({ configured: true, recentLockStarts: 0 }), "send");
    assert.equal(lockoutAlertDecision({ configured: true, recentLockStarts: 2 }), "already_alerted");
    assert.equal(lockoutAlertDecision({ configured: false, recentLockStarts: 0 }), "not_configured");
  });
  it("goes to active admins and the superadmin, not the person locked out, a reviewer or a switched-off login", () => {
    const member = (adminUserId: string, role: string, disabledAt: Date | null = null) => ({ adminUserId, role, disabledAt });
    assert.equal(isAlertRecipient(member("b", "admin"), "a"), true);
    assert.equal(isAlertRecipient(member("b", "superadmin"), "a"), true);
    assert.equal(isAlertRecipient(member("b", "admin, superadmin"), "a"), true);
    assert.equal(isAlertRecipient(member("a", "admin"), "a"), false);
    assert.equal(isAlertRecipient(member("b", "reviewer"), "a"), false);
    assert.equal(isAlertRecipient(member("b", "admin", new Date()), "a"), false);
    assert.equal(isAlertRecipient(member("b", "user"), "a"), false);
  });
  it("writes an email with the name escaped, the time, a link and no address", () => {
    const mail = lockoutEmail({ name: `<b>"Eve" & co</b>`, whenText: "2026-12-18 10:00 UTC", url: "https://admin.example.test/security" });
    assert.match(mail.subject, /locked/);
    assert.ok(mail.html.includes("&lt;b&gt;&quot;Eve&quot; &amp; co&lt;/b&gt;"));
    assert.ok(!mail.html.includes("<b>\"Eve\""));
    assert.ok(mail.text.includes("2026-12-18 10:00 UTC") && mail.text.includes("https://admin.example.test/security"));
    assert.ok(!/@/.test(mail.text), "no email address");
  });
});
