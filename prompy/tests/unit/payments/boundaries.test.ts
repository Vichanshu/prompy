import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, it } from "node:test";

/**
 * Keeps the payments layers apart so a gateway can be swapped by touching only
 * its own folder: nothing outside lib/payments/providers/<name>/ (and the
 * browser launcher for it) may import a gateway SDK or name a gateway.
 */

const root = process.cwd();
const skip = new Set(["node_modules", ".next", "generated", ".git"]);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (skip.has(name)) return [];
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}
const rel = (path: string) => relative(root, path).split(sep).join("/");
const sources = ["app", "components", "lib", "proxy.ts"].flatMap((entry) => {
  const path = join(root, entry);
  return statSync(path).isDirectory() ? files(path) : [path];
});

describe("payment layer boundaries", () => {
  it("imports the Cashfree SDK in exactly one file", () => {
    const importers = sources.filter((path) => /from\s+["']cashfree-pg["']|require\(["']cashfree-pg["']\)/.test(readFileSync(path, "utf8")));
    assert.deepEqual(importers.map(rel), ["lib/payments/providers/cashfree/client.ts"]);
  });

  it("names no gateway outside its provider folder, its launcher and the registry", () => {
    const allowed = (path: string) =>
      path.startsWith("lib/payments/providers/cashfree/") ||
      path.startsWith("components/checkout/launchers/") ||
      path === "lib/payments/registry.ts";
    const offenders = sources.map(rel).filter((path) => !allowed(path) && /cashfree|razorpay|stripe/i.test(readFileSync(join(root, path), "utf8")));
    assert.deepEqual(offenders, []);
  });

  it("keeps the pure payments modules free of server and database imports", () => {
    const pure = sources
      .map(rel)
      .filter((path) => path.startsWith("lib/payments/") && !path.endsWith("registry.ts") && !/providers\/cashfree\/(client|index)\.ts$/.test(path));
    for (const path of pure) {
      const source = readFileSync(join(root, path), "utf8");
      assert.doesNotMatch(source, /from\s+["']@\/lib\/(db|server)/, path);
      assert.doesNotMatch(source, /server-only/, path);
    }
  });

  it("never lets a browser file read a payment secret", () => {
    const client = sources.map(rel).filter((path) => path.startsWith("components/checkout/") || path.startsWith("lib/checkout/"));
    assert.ok(client.length > 0);
    for (const path of client) {
      assert.doesNotMatch(readFileSync(join(root, path), "utf8"), /process\.env|CLIENT_SECRET|serverEnv/, path);
    }
  });

  it("uses no NEXT_PUBLIC_ variable for a payment setting", () => {
    for (const path of sources) assert.doesNotMatch(readFileSync(path, "utf8"), /NEXT_PUBLIC_(CASHFREE|PAYMENT)/, rel(path));
  });
});
