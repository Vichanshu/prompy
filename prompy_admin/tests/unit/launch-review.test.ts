import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { PERMISSIONS } from "@/lib/auth/permissions";

/**
 * The launch review (issue #58) kept as tests. These read the source on purpose: a new page or action
 * that skips a check fails here, so the review does not go stale after launch.
 */
const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (path: string) => readFileSync(join(root, path), "utf8");

function walk(dir: string, match: RegExp, out: string[] = []): string[] {
  for (const name of readdirSync(join(root, dir))) {
    const path = `${dir}/${name}`;
    if (name === "node_modules" || name === ".next") continue;
    if (statSync(join(root, path)).isDirectory()) walk(path, match, out);
    else if (match.test(path)) out.push(path);
  }
  return out;
}

/** Pages that are open to every signed-in staff member by design. */
const PAGES_WITHOUT_PERMISSION = new Set(["app/(admin)/step-up/page.tsx"]);
/** Actions that are not permission-gated writes: signing out, the emailed step-up code. */
const ACTIONS_NOT_WRAPPED = new Set(["app/(admin)/actions.ts", "app/(admin)/step-up/actions.ts"]);

test("every signed-in page checks the staff member's permission", () => {
  const missing = walk("app/(admin)", /page\.tsx$/)
    .filter((page) => !PAGES_WITHOUT_PERMISSION.has(page))
    .filter((page) => {
      const source = read(page);
      // The analytics pages share one guard (checked below).
      if (/<TrafficPage\b|await analyticsRange\(/.test(source)) return false;
      return !(/requireStaff\(/.test(source) && /\bcan\(/.test(source));
    });
  assert.deepEqual(missing, []);
  const frame = read("components/analytics/page-frame.tsx");
  assert.match(frame, /await requireStaff\(\);\s*if \(!can\(staff\.role, "analytics\.view"\)\) notFound\(\);/);
  assert.match(frame, /const range = await analyticsRange\(searchParams\);/);
});

test("every write goes through the action pipeline with a real permission and a strict schema", () => {
  const files = walk("app/(admin)", /actions\.ts$/).filter((file) => !ACTIONS_NOT_WRAPPED.has(file));
  assert.ok(files.length >= 10, "the action files were found");
  for (const file of files) {
    const source = read(file);
    const calls = [...source.matchAll(/const (\w+) = (adminFormAction|adminAction)\(\{([\s\S]*?)\n\}\);/g)];
    assert.ok(calls.length > 0, `${file} defines no wrapped action`);
    const wrapped = new Set<string>();
    for (const [, name, , body] of calls) {
      wrapped.add(name);
      const permission = /permission: "([^"]+)"/.exec(body)?.[1];
      assert.ok(permission && permission in PERMISSIONS, `${file}: ${name} has no known permission`);
      assert.match(body, /schema:/, `${file}: ${name} has no input schema`);
    }
    // every exported action must call one of the wrapped ones, so none writes directly
    for (const match of source.matchAll(/export async function (\w+)\([^)]*\)[^{]*\{([\s\S]*?)\n\}/g)) {
      const [, name, body] = match;
      assert.ok([...wrapped].some((w) => new RegExp(`await ${w}\\(`).test(body)), `${file}: ${name} does not call a wrapped action`);
    }
  }
});

test("no page or component builds raw HTML, reads secrets, or calls the database directly", () => {
  const files = [...walk("app", /\.tsx?$/), ...walk("components", /\.tsx?$/)];
  const bad: string[] = [];
  for (const file of files) {
    const source = read(file);
    if (/dangerouslySetInnerHTML/.test(source)) bad.push(`${file}: raw HTML`);
    if (/process\.env\.(?!NODE_ENV)/.test(source)) bad.push(`${file}: reads an environment variable`);
    if (/from "pg"|from "@\/lib\/db"/.test(source) && !/lib\/server/.test(file)) bad.push(`${file}: opens the database`);
  }
  assert.deepEqual(bad, []);
});

test("no page or component uses an inline style, which the Content-Security-Policy blocks on first load", () => {
  const bad = [...walk("app", /\.tsx$/), ...walk("components", /\.tsx$/)].filter((file) => /\sstyle=\{/.test(read(file)));
  assert.deepEqual(bad, []);
});

test("no client file imports server-only code", () => {
  const bad = [...walk("app", /\.tsx$/), ...walk("components", /\.tsx$/)]
    .filter((file) => read(file).startsWith('"use client"'))
    .filter((file) => /from "@\/lib\/server|from "server-only"/.test(read(file)));
  assert.deepEqual(bad, []);
});

test("no tracked file holds a real secret, key or connection string", () => {
  let tracked: string[];
  try {
    tracked = execFileSync("git", ["ls-files"], { cwd: join(root, ".."), encoding: "utf8" }).split("\n").filter(Boolean);
  } catch {
    return; // no git checkout (a source archive): the CI checkout runs this
  }
  const patterns: [string, RegExp][] = [
    ["a database password in a connection string", /postgres(?:ql)?:\/\/[^:/\s"'`]+:(?!\*|PASSWORD|password|pass\b|secret|x{3,}|\$\{|%s|<)[^@\s"'`]{8,}@/],
    ["a Neon password", /npg_[A-Za-z0-9]{8,}/],
    ["a Resend key", /\bre_[A-Za-z0-9]{20,}/],
    ["a live payment key", /\b(?:sk_live|rzp_live)_[A-Za-z0-9]+/],
    ["a private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
    ["an AWS access key", /\bAKIA[0-9A-Z]{16}\b/],
  ];
  const found: string[] = [];
  for (const file of tracked) {
    if (/\.(png|jpe?g|webp|ico|woff2?|lock)$|package-lock\.json$/.test(file)) continue;
    let text: string;
    try {
      text = readFileSync(join(root, "..", file), "utf8");
    } catch {
      continue;
    }
    for (const [label, pattern] of patterns) if (pattern.test(text)) found.push(`${file}: ${label}`);
  }
  assert.deepEqual(found, []);
});
