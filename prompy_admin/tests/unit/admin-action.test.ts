import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { z } from "zod";

import { ALL_PERMISSIONS, can, needsStepUp, type Permission } from "@/lib/auth/permissions";
import { STAFF_ROLES, type StaffRole } from "@/lib/auth/roles";
import { ActionError, formToObject, originAllowed, runAction, type ActorView, type Deps } from "@/lib/server/action-core";

const SITE = "https://admin.example.test";
const NOW = new Date("2026-12-15T12:00:00Z");

function makeDeps(over: Partial<Deps> & { actor?: ActorView | null } = {}) {
  const calls = { allowWrite: 0, handler: 0, logs: [] as string[] };
  const { actor, ...rest } = over;
  const deps: Deps = {
    getActor: async () => (actor === undefined ? makeActor("superadmin") : actor),
    getRequestOrigin: async () => ({ origin: SITE, fetchSite: "same-origin", siteOrigin: SITE }),
    allowWrite: async () => {
      calls.allowWrite++;
      return true;
    },
    mapError: () => null,
    now: () => NOW,
    stepUpSeconds: 600,
    log: (message) => calls.logs.push(message),
    ...rest,
  };
  return { deps, calls };
}

function makeActor(role: StaffRole, stepUpAgoSeconds: number | null = 30): ActorView {
  return {
    adminUserId: "a1",
    prompyUserId: "u1",
    role,
    sessionId: "s1",
    stepUpAt: stepUpAgoSeconds === null ? null : new Date(NOW.getTime() - stepUpAgoSeconds * 1000),
  };
}

const spec = (permission: Permission, handler: () => Promise<unknown> = async () => "done") => ({
  permission,
  schema: z.strictObject({ id: z.string().min(1).max(10) }),
  handler,
});

describe("every action against every role", () => {
  for (const permission of ALL_PERMISSIONS) {
    for (const role of STAFF_ROLES) {
      const allowed = can(role, permission);
      it(`${permission} for ${role}: ${allowed ? "runs the handler" : "is refused before it runs"}`, async () => {
        let ran = 0;
        const { deps } = makeDeps({ actor: makeActor(role) });
        const result = await runAction(deps, spec(permission, async () => ++ran), { id: "x" });
        assert.equal(result.ok, allowed);
        assert.equal(ran, allowed ? 1 : 0, "the handler never runs for a refused role");
        if (!allowed) assert.equal(!result.ok && result.code, "forbidden");
      });
    }
  }
});

describe("the steps, in order", () => {
  it("refuses a cross-site post before anything else, even when signed out", async () => {
    const { deps } = makeDeps({ actor: null, getRequestOrigin: async () => ({ origin: "https://evil.test", fetchSite: "cross-site", siteOrigin: SITE }) });
    const result = await runAction(deps, spec("staff.view"), { id: "x" });
    assert.deepEqual(!result.ok && result.code, "wrong_origin");
  });

  it("accepts a same-origin post with no Origin header, and refuses one with neither", () => {
    assert.equal(originAllowed({ origin: null, fetchSite: "same-origin", siteOrigin: SITE }), true);
    assert.equal(originAllowed({ origin: null, fetchSite: null, siteOrigin: SITE }), false);
    assert.equal(originAllowed({ origin: null, fetchSite: "cross-site", siteOrigin: SITE }), false);
    assert.equal(originAllowed({ origin: SITE, fetchSite: "cross-site", siteOrigin: SITE }), true);
    assert.equal(originAllowed({ origin: `${SITE}.evil.test`, fetchSite: "same-origin", siteOrigin: SITE }), false);
  });

  it("refuses when signed out", async () => {
    const { deps } = makeDeps({ actor: null });
    const result = await runAction(deps, spec("staff.view"), { id: "x" });
    assert.equal(!result.ok && result.code, "signed_out");
  });

  it("checks the permission before the input and before spending the write limit", async () => {
    const { deps, calls } = makeDeps({ actor: makeActor("reviewer") });
    const result = await runAction(deps, spec("staff.invite"), { not: "valid" });
    assert.equal(!result.ok && result.code, "forbidden");
    assert.equal(calls.allowWrite, 0);
    assert.ok(calls.logs.some((line) => line.includes("staff.invite")));
  });

  it("asks for a fresh code on destructive actions only", async () => {
    assert.ok(needsStepUp("staff.remove"));
    const stale = makeDeps({ actor: makeActor("superadmin", 601) });
    assert.equal((await runAction(stale.deps, spec("staff.remove"), { id: "x" })).ok, false);
    const none = makeDeps({ actor: makeActor("superadmin", null) });
    const noCode = await runAction(none.deps, spec("staff.remove"), { id: "x" });
    assert.equal(!noCode.ok && noCode.code, "step_up_required");
    const fresh = makeDeps({ actor: makeActor("superadmin", 599) });
    assert.equal((await runAction(fresh.deps, spec("staff.remove"), { id: "x" })).ok, true);
    const readOnly = makeDeps({ actor: makeActor("superadmin", null) });
    assert.equal((await runAction(readOnly.deps, spec("staff.view"), { id: "x" })).ok, true, "no code needed to look");
  });

  it("refuses unknown keys, wrong types and oversize values", async () => {
    const { deps } = makeDeps();
    for (const bad of [{ id: "x", extra: 1 }, { id: 5 }, { id: "" }, { id: "x".repeat(11) }, {}, null, "string", [], { id: ["a"] }]) {
      const result = await runAction(deps, spec("staff.view"), bad);
      assert.equal(!result.ok && result.code, "invalid_input", JSON.stringify(bad));
    }
  });

  it("stops at the write limit", async () => {
    const { deps } = makeDeps({ allowWrite: async () => false });
    const result = await runAction(deps, spec("staff.view"), { id: "x" });
    assert.equal(!result.ok && result.code, "rate_limited");
  });

  it("gives the handler the validated input and the actor", async () => {
    const { deps } = makeDeps({ actor: makeActor("admin") });
    let seen: unknown;
    const result = await runAction(deps, { permission: "user.view", schema: z.strictObject({ id: z.string().trim().toLowerCase() }), handler: async (input, actor) => (seen = { input, actor: actor.role }) }, { id: "  ABC " });
    assert.ok(result.ok);
    assert.deepEqual(seen, { input: { id: "abc" }, actor: "admin" });
  });
});

describe("errors", () => {
  it("passes on an error the handler raised on purpose", async () => {
    const { deps } = makeDeps();
    const result = await runAction(deps, spec("staff.view", async () => { throw new ActionError("mail_failed", "Mail failed."); }), { id: "x" });
    assert.deepEqual(result, { ok: false, code: "mail_failed", error: "Mail failed." });
  });
  it("maps a known database error to a plain message", async () => {
    const { deps } = makeDeps({ mapError: (error) => (String(error).includes("prompy_admin_not_superadmin") ? { code: "not_superadmin", message: "Only the superadmin can do this." } : null) });
    const result = await runAction(deps, spec("staff.view", async () => { throw new Error("prompy_admin_not_superadmin"); }), { id: "x" });
    assert.deepEqual(result, { ok: false, code: "not_superadmin", error: "Only the superadmin can do this." });
  });
  it("hides an unknown error from the person and logs only its type", async () => {
    const { deps, calls } = makeDeps();
    const result = await runAction(deps, spec("staff.view", async () => { throw new Error("password=hunter2 at 10.0.0.5"); }), { id: "x" });
    assert.equal(!result.ok && result.code, "failed");
    assert.ok(!JSON.stringify(result).includes("hunter2"));
    assert.ok(calls.logs.every((line) => !line.includes("hunter2")));
  });
});

describe("forms", () => {
  it("keeps every value a string and drops framework fields", () => {
    const form = new FormData();
    form.set("id", "42");
    form.append("tag", "a");
    form.append("tag", "b");
    form.set("$ACTION_ID_abc", "secret-framework-id");
    assert.deepEqual(formToObject(form), { id: "42", tag: ["a", "b"] });
  });
});

/** Every Server Action file under app/(admin) must use the wrapper. Sign-in pages are separate (they are not behind a session). */
describe("no admin write skips the wrapper", () => {
  const root = fileURLToPath(new URL("../../app/(admin)", import.meta.url));
  // Own-session security steps, not admin writes: each one checks the session itself.
  const OWN_SESSION = new Set(["actions.ts", "step-up/actions.ts"]);
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (/actions?\.ts$/.test(name)) files.push(full);
    }
  };
  walk(root);

  it("finds the action files", () => assert.ok(files.length >= 2));

  for (const file of files) {
    const name = relative(root, file).replaceAll("\\", "/");
    if (OWN_SESSION.has(name)) continue;
    it(`${name}: every exported action runs through adminAction or adminFormAction`, () => {
      const source = readFileSync(file, "utf8");
      assert.match(source, /^"use server";/m);
      const wrapped = [...source.matchAll(/const (\w+)\s*=\s*admin(?:Form)?Action\(/g)].map((match) => match[1]);
      const exported = [...source.matchAll(/export async function (\w+)\s*\([^)]*\)[^{]*\{([\s\S]*?)\n\}/g)];
      assert.ok(exported.length > 0, "has exported actions");
      for (const [, fn, body] of exported) {
        assert.ok(wrapped.some((wrapper) => new RegExp(`\\b${wrapper}\\(`).test(body)), `${fn} does not call an adminAction`);
        assert.doesNotMatch(body, /\bdb\./, `${fn} touches the database directly`);
      }
      assert.doesNotMatch(source, /export (const|let|var|function) /, "only async functions may be exported from a server file");
    });
  }

  it("lists the own-session files so a new one cannot be hidden here silently", () => {
    for (const name of OWN_SESSION) assert.ok(files.some((file) => relative(root, file).replaceAll("\\", "/") === name), `${name} is allow-listed but missing`);
  });
});
