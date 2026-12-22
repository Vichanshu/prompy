import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { isActive, NAV_ITEMS, navFor } from "@/lib/nav";

test("every sidebar entry points at a page that exists", () => {
  for (const item of NAV_ITEMS) {
    const page = item.href === "/" ? "app/(admin)/page.tsx" : `app/(admin)${item.href}/page.tsx`;
    assert.ok(existsSync(new URL(`../../${page}`, import.meta.url)), `${item.href} has no page`);
  }
});

test("active state matches whole path segments only", () => {
  assert.equal(isActive("/", "/"), true);
  assert.equal(isActive("/users", "/"), false);
  assert.equal(isActive("/users/42", "/users"), true);
  assert.equal(isActive("/users-old", "/users"), false);
});

test("each role sees only the entries its permissions allow", () => {
  assert.deepEqual(navFor("reviewer").map((item) => item.href), ["/", "/review", "/curation", "/reports", "/prompts", "/audit"]);
  assert.deepEqual(navFor("admin").map((item) => item.href), ["/", "/analytics", "/review", "/curation", "/reports", "/prompts", "/users", "/orders", "/withdrawals", "/hubs", "/tags", "/search", "/jobs", "/security", "/settings", "/audit"]);
  assert.deepEqual(navFor("superadmin").map((item) => item.href), ["/", "/analytics", "/review", "/curation", "/reports", "/prompts", "/users", "/orders", "/withdrawals", "/hubs", "/tags", "/search", "/jobs", "/security", "/settings", "/audit", "/staff"]);
});
