import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { isActive, NAV_ITEMS } from "@/lib/nav";

test("every sidebar entry points at a page that exists", () => {
  for (const item of NAV_ITEMS) {
    const page = item.href === "/" ? "app/page.tsx" : `app${item.href}/page.tsx`;
    assert.ok(existsSync(new URL(`../../${page}`, import.meta.url)), `${item.href} has no page`);
  }
});

test("active state matches whole path segments only", () => {
  assert.equal(isActive("/", "/"), true);
  assert.equal(isActive("/users", "/"), false);
  assert.equal(isActive("/users/42", "/users"), true);
  assert.equal(isActive("/users-old", "/users"), false);
});
