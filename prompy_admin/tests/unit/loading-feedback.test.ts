import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const root = fileURLToPath(new URL("../../", import.meta.url));

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) files(path, out);
    else if (path.endsWith(".tsx")) out.push(path);
  }
  return out;
}

test("the signed-in pages have a loading screen inside the page frame", () => {
  assert.ok(existsSync(join(root, "app/(admin)/loading.tsx")), "without it a click on a sidebar link shows nothing until the page is ready");
});

test("no server page uses a plain submit button, so every press shows it worked", () => {
  const offenders = files(join(root, "app/(admin)"))
    .filter((f) => !readFileSync(f, "utf8").startsWith('"use client"'))
    .filter((f) => /<button[^>]*type="submit"/.test(readFileSync(f, "utf8")));
  assert.deepEqual(offenders.map((f) => f.replace(root, "")), []);
});

test("no page reloads the whole browser page for a filter", () => {
  const offenders = files(join(root, "app")).filter((f) => /<form[^>]*method="get"/.test(readFileSync(f, "utf8")));
  assert.deepEqual(offenders.map((f) => f.replace(root, "")), []);
});

test("the sidebar shows a spinner on a link that is loading", () => {
  assert.match(readFileSync(join(root, "components/nav-links.tsx"), "utf8"), /useLinkStatus/);
});
