import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { cookieName, cookieOverrides, COOKIE_KEYS } from "@/lib/auth/cookies";
import { codeEmail, escapeHtml, inviteEmail, resetEmail } from "@/lib/auth/email-templates";
import { isEmailLike } from "@/lib/auth/form-state";
import { clientIp } from "@/lib/auth/ip";
import { validateNewPassword } from "@/lib/auth/password";
import { safeNext } from "@/lib/auth/redirect";
import { atLeast, INVITABLE_ROLES, isInvitableRole, staffRoleOf } from "@/lib/auth/roles";
import { sha256, newToken, TOKEN_PATTERN } from "@/lib/server/auth/hash";
import { evaluateAccess } from "@/lib/server/auth/access";

describe("safeNext", () => {
  it("keeps paths on this site", () => {
    assert.equal(safeNext("/staff"), "/staff");
    assert.equal(safeNext("/staff?x=1"), "/staff?x=1");
  });
  it("refuses other hosts, schemes and tricks", () => {
    for (const bad of ["https://evil.test", "//evil.test", "/\\evil.test", "javascript:alert(1)", "evil", "", "/a\nb", "/a\\b"]) {
      assert.equal(safeNext(bad), "/", bad);
    }
    assert.equal(safeNext("/" + "a".repeat(300)), "/");
    assert.equal(safeNext(undefined), "/");
    assert.equal(safeNext(["/x"] as unknown), "/");
  });
  it("does not send people back into the sign-in pages", () => {
    for (const loop of ["/sign-in", "/sign-in/code", "/invite/abc", "/reset/abc", "/forgot-password"]) {
      assert.equal(safeNext(loop, "/home"), "/home", loop);
    }
  });
});

describe("roles", () => {
  it("picks the highest staff role from a stored list", () => {
    assert.equal(staffRoleOf("reviewer"), "reviewer");
    assert.equal(staffRoleOf("user,admin"), "admin");
    assert.equal(staffRoleOf("reviewer, superadmin"), "superadmin");
    assert.equal(staffRoleOf("user"), null);
    assert.equal(staffRoleOf(null), null);
    assert.equal(staffRoleOf("owner"), null);
  });
  it("orders reviewer < admin < superadmin", () => {
    assert.ok(atLeast("superadmin", "admin"));
    assert.ok(atLeast("admin", "reviewer"));
    assert.ok(!atLeast("reviewer", "admin"));
    assert.ok(!atLeast("admin", "superadmin"));
  });
  it("never offers superadmin as an invitable role", () => {
    assert.deepEqual([...INVITABLE_ROLES], ["reviewer", "admin"]);
    assert.equal(isInvitableRole("superadmin"), false);
    assert.equal(isInvitableRole("user"), false);
  });
});

describe("new passwords", () => {
  const email = "priya.sharma@example.test";
  it("needs 12 to 128 characters and a matching repeat", () => {
    assert.match(validateNewPassword("short", "short", email) ?? "", /at least 12/);
    assert.match(validateNewPassword("a".repeat(129), "a".repeat(129), email) ?? "", /at most 128/);
    assert.match(validateNewPassword("correct horse battery", "different one here", email) ?? "", /do not match/);
    assert.equal(validateNewPassword("correct horse battery", "correct horse battery", email), null);
  });
  it("refuses the email, its local part, repeats and common choices", () => {
    assert.ok(validateNewPassword(email, email, email));
    assert.ok(validateNewPassword("my-priya.sharma-1", "my-priya.sharma-1", email));
    assert.ok(validateNewPassword("aaaaaaaaaaaaaa", "aaaaaaaaaaaaaa", email));
    assert.ok(validateNewPassword("PasswordPassword", "PasswordPassword", email));
  });
});

describe("cookies", () => {
  it("uses the __Host- prefix only when secure", () => {
    assert.equal(cookieName("session_token", true), "__Host-padm.session_token");
    assert.equal(cookieName("session_token", false), "padm.session_token");
  });
  it("names every cookie Better Auth may set", () => {
    const names = Object.values(cookieOverrides(true)).map((entry) => entry.name);
    assert.equal(names.length, COOKIE_KEYS.length);
    assert.ok(names.every((name) => name.startsWith("__Host-padm.")));
    assert.equal(new Set(names).size, names.length);
  });
});

describe("client address", () => {
  const headers = (values: Record<string, string>) => ({ get: (name: string) => values[name] ?? null });
  it("prefers the platform header and ignores junk", () => {
    assert.equal(clientIp(headers({ "x-vercel-forwarded-for": "203.0.113.9", "x-forwarded-for": "198.51.100.1" })), "203.0.113.9");
    assert.equal(clientIp(headers({ "x-forwarded-for": "198.51.100.1, 10.0.0.1" })), "198.51.100.1");
    assert.equal(clientIp(headers({ "x-forwarded-for": "not-an-ip" })), "unknown");
    assert.equal(clientIp(headers({})), "unknown");
    assert.equal(clientIp(headers({ "x-real-ip": "2001:db8::1" })), "2001:db8::1");
  });
});

describe("email", () => {
  it("accepts ordinary addresses only", () => {
    assert.ok(isEmailLike("a@b.co"));
    for (const bad of ["", "a", "a@", "@b.co", "a b@c.co", "a@b c.co"]) assert.equal(isEmailLike(bad), false, bad);
  });
  it("escapes names that come from people", () => {
    assert.equal(escapeHtml(`<b>"x"&'y'</b>`), "&lt;b&gt;&quot;x&quot;&amp;&#39;y&#39;&lt;/b&gt;");
    const mail = inviteEmail({ name: `<script>alert(1)</script>`, roleLabel: "Admin", url: "https://admin.test/invite/abc", hours: 24 });
    assert.ok(!mail.html.includes("<script>"));
    assert.ok(mail.html.includes("&lt;script&gt;"));
  });
  it("puts the code, its life and a warning in the sign-in email", () => {
    const mail = codeEmail({ code: "123456" });
    assert.ok(mail.subject.includes("123456"));
    assert.match(mail.text, /expires in 5 minutes/);
    assert.match(mail.text, /never ask for it/);
  });
  it("says how long invite and reset links last", () => {
    assert.match(inviteEmail({ name: "A", roleLabel: "Reviewer", url: "https://x.test/i", hours: 24 }).text, /24 hours/);
    assert.match(resetEmail({ name: "A", url: "https://x.test/r", minutes: 60 }).text, /60 minutes/);
  });
});

describe("link tokens", () => {
  it("are long, URL-safe and unique, and only their hash is kept", () => {
    const a = newToken();
    const b = newToken();
    assert.match(a, TOKEN_PATTERN);
    assert.notEqual(a, b);
    assert.match(sha256(a), /^[0-9a-f]{64}$/);
    assert.notEqual(sha256(a), a);
  });
  it("rejects anything that is not a token", () => {
    for (const bad of ["", "short", "a".repeat(44), `${"a".repeat(42)}!`, "../etc/passwd"]) assert.equal(TOKEN_PATTERN.test(bad), false, bad);
  });
});

describe("staff access", () => {
  const row = {
    admin_user_id: "a1", prompy_user_id: "u1", login_email: "a@b.co", prompy_email: "A@B.co",
    prompy_email_verified: true, role: "admin", is_banned_now: false, disabled_at: null, two_factor_enabled: true,
  };
  it("allows an active reviewer, admin or superadmin", () => {
    for (const role of ["reviewer", "admin", "superadmin"]) assert.equal(evaluateAccess({ ...row, role })?.role, role);
  });
  it("refuses a member, a banned or switched-off login, an unverified or changed email, and no two-factor", () => {
    assert.equal(evaluateAccess(undefined), null);
    assert.equal(evaluateAccess({ ...row, role: "user" }), null);
    assert.equal(evaluateAccess({ ...row, is_banned_now: true }), null);
    assert.equal(evaluateAccess({ ...row, disabled_at: new Date() }), null);
    assert.equal(evaluateAccess({ ...row, prompy_email_verified: false }), null);
    assert.equal(evaluateAccess({ ...row, prompy_email: "other@b.co" }), null);
    assert.equal(evaluateAccess({ ...row, two_factor_enabled: false }), null);
  });
});
