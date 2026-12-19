import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { formToObject } from "@/lib/server/action-core";
import { reindexBulkSchema, reindexOneSchema, retrySchema, runNowSchema } from "@/lib/search/actions";
import { withParam } from "@/lib/redirect";

describe("adding a notice or error to a page address", () => {
  it("starts a query string when there is none", () => {
    assert.equal(withParam("/hubs", "notice", "hub_created"), "/hubs?notice=hub_created");
    assert.equal(withParam("/users/abc/ban", "error", "invalid_input"), "/users/abc/ban?error=invalid_input");
  });
  it("keeps the existing query string instead of breaking it", () => {
    assert.equal(withParam("/search?tab=jobs", "notice", "retried"), "/search?tab=jobs&notice=retried");
    assert.equal(withParam("/search?tab=jobs", "error", "search_run_failed"), "/search?tab=jobs&error=search_run_failed");
    assert.equal(withParam("/search/reindex?target=0197f1a0-0000-7000-8000-000000000001", "error", "forbidden"), "/search/reindex?target=0197f1a0-0000-7000-8000-000000000001&error=forbidden");
  });
  it("replaces an earlier notice or error rather than stacking them", () => {
    assert.equal(withParam("/search?tab=jobs&error=failed", "notice", "ran"), "/search?tab=jobs&notice=ran");
    assert.equal(withParam("/p?notice=a&error=b", "error", "c"), "/p?error=c");
  });
  it("encodes the value", () => {
    assert.equal(withParam("/p", "error", "a b&c=d"), "/p?error=a+b%26c%3Dd");
  });
});

describe("the forms post exactly the fields their schemas accept", () => {
  const form = (fields: Record<string, string>) => {
    const data = new FormData();
    for (const [key, value] of Object.entries(fields)) data.set(key, value);
    return formToObject(data);
  };
  const id = "0197f1a0-0000-7000-8000-000000000001";
  it("the prompt page's re-index button posts only the target", () => {
    assert.ok(reindexOneSchema.safeParse(form({ target: id })).success);
    assert.equal(reindexOneSchema.safeParse(form({ target: id, back: `/prompts/${id}` })).success, false, "a stray field is still refused");
    assert.equal(reindexOneSchema.safeParse(form({ target: id, force: "yes" })).success, false, "no force without a code");
  });
  it("the Search page and re-index page forms are accepted as built", () => {
    assert.ok(retrySchema.safeParse(form({ confirm: "yes" })).success);
    assert.ok(runNowSchema.safeParse(form({})).success);
    assert.ok(reindexBulkSchema.safeParse(form({ target: "all", force: "no", confirm: "yes" })).success);
    assert.ok(reindexBulkSchema.safeParse(form({ target: id, force: "yes", confirm: "yes" })).success);
  });
});
