import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { hubRequestResolveSchema, taxonomyErrorKey, TAXONOMY_ERRORS } from "@/lib/taxonomy/rules";

const base = { id: "0190a5e0-0000-7000-8000-000000000000", expected: "2026-12-26T10:00:00.000Z" };

describe("hub request decision form", () => {
  it("accepts with or without a note", () => {
    assert.equal(hubRequestResolveSchema.safeParse({ ...base, decision: "accepted" }).success, true);
    assert.equal(hubRequestResolveSchema.safeParse({ ...base, decision: "accepted", note: "Added." }).success, true);
  });

  it("needs a note to decline", () => {
    assert.equal(hubRequestResolveSchema.safeParse({ ...base, decision: "declined" }).success, false);
    assert.equal(hubRequestResolveSchema.safeParse({ ...base, decision: "declined", note: "   " }).success, false);
    assert.equal(hubRequestResolveSchema.safeParse({ ...base, decision: "declined", note: "Too narrow." }).success, true);
  });

  it("refuses long notes, other decisions and extra fields", () => {
    assert.equal(hubRequestResolveSchema.safeParse({ ...base, decision: "declined", note: "x".repeat(501) }).success, false);
    assert.equal(hubRequestResolveSchema.safeParse({ ...base, decision: "open", note: "x" }).success, false);
    assert.equal(hubRequestResolveSchema.safeParse({ ...base, decision: "accepted", status: "open" }).success, false);
  });

  it("turns the database's refusals into plain messages", () => {
    assert.equal(taxonomyErrorKey(new Error("prompy_hub_request_stale")), "hub_request_changed");
    assert.equal(taxonomyErrorKey(new Error("prompy_hub_request_note_required")), "hub_request_note_needed");
    assert.ok(TAXONOMY_ERRORS.hub_request_changed.length > 10);
  });
});
