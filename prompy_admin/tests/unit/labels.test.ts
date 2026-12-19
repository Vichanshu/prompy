import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { can } from "@/lib/auth/permissions";
import { canRecordTest, dayText, isFutureDay, isRealDay, labelText, MODEL_MAX, NOTES_MAX, recordNote, recordTestSchema, TEST_ERRORS, testableState, testErrorKey } from "@/lib/labels/rules";
import { STAFF_ERRORS } from "@/lib/server/auth/staff-admin";

const ID = "0193a5b2-7c3d-7e11-8a42-5b1f0c9d2e77";
const good = { target: ID, submittedAt: "2026-12-16T10:00:00.000Z", model: "Claude Opus", testedOn: "2026-12-16", outcome: "pass", notes: "Worked.", back: "prompt", promptId: ID };

describe("days", () => {
  it("accepts real calendar days only", () => {
    assert.equal(isRealDay("2026-12-17"), true);
    assert.equal(isRealDay("2026-02-30"), false);
    assert.equal(isRealDay("17-12-2026"), false);
    assert.equal(isRealDay(""), false);
  });
  it("calls only a later UTC day the future", () => {
    const now = new Date("2026-12-17T23:59:59Z");
    assert.equal(dayText(now), "2026-12-17");
    assert.equal(isFutureDay("2026-12-17", now), false);
    assert.equal(isFutureDay("2026-12-18", now), true);
    assert.equal(isFutureDay("2025-01-01", now), false);
  });
});

describe("record form", () => {
  it("accepts a normal record and trims text", () => {
    const parsed = recordTestSchema.parse({ ...good, model: "  GPT  ", notes: "  fine  " });
    assert.equal(parsed.model, "GPT");
    assert.equal(parsed.notes, "fine");
  });
  it("makes notes optional and the page choice a fixed list", () => {
    const { notes: _notes, promptId: _promptId, ...rest } = good;
    assert.equal(recordTestSchema.parse(rest).notes, "");
    assert.equal(recordTestSchema.safeParse({ ...good, back: "elsewhere" }).success, false);
  });
  it("caps the model name and the notes", () => {
    assert.equal(recordTestSchema.safeParse({ ...good, model: "m".repeat(MODEL_MAX) }).success, true);
    assert.equal(recordTestSchema.safeParse({ ...good, model: "m".repeat(MODEL_MAX + 1) }).success, false);
    assert.equal(recordTestSchema.safeParse({ ...good, model: "   " }).success, false);
    assert.equal(recordTestSchema.safeParse({ ...good, notes: "n".repeat(NOTES_MAX) }).success, true);
    assert.equal(recordTestSchema.safeParse({ ...good, notes: "n".repeat(NOTES_MAX + 1) }).success, false);
  });
  it("refuses control characters in the model name and notes, but allows line breaks in notes", () => {
    assert.equal(recordTestSchema.safeParse({ ...good, model: "a\u0000b" }).success, false);
    assert.equal(recordTestSchema.safeParse({ ...good, notes: "a\u0007b" }).success, false);
    assert.equal(recordTestSchema.safeParse({ ...good, notes: "line one\nline two" }).success, true);
  });
  it("takes only pass or fail, a real day, and no tester field", () => {
    assert.equal(recordTestSchema.safeParse({ ...good, outcome: "maybe" }).success, false);
    assert.equal(recordTestSchema.safeParse({ ...good, testedOn: "2026-02-30" }).success, false);
    assert.equal(recordTestSchema.safeParse({ ...good, testedBy: "someone" }).success, false);
    assert.equal(recordTestSchema.safeParse({ ...good, target: "nope" }).success, false);
  });
  it("needs the submission time the page showed", () => {
    const { submittedAt: _omit, ...without } = good;
    assert.equal(recordTestSchema.safeParse(without).success, false);
    assert.equal(recordTestSchema.safeParse({ ...good, submittedAt: "yesterday" }).success, false);
  });
});

describe("who and what", () => {
  it("reviewers and admins record; the owner of the prompt does not", () => {
    assert.equal(can("reviewer", "test.record"), true);
    assert.equal(canRecordTest(true, "a", "b"), true);
    assert.equal(canRecordTest(true, "a", "a"), false);
    assert.equal(canRecordTest(true, "a", "a", "reviewer"), false, "a reviewer does not record on their own prompt");
    assert.equal(canRecordTest(true, "a", "a", "admin"), true, "an admin may");
    assert.equal(canRecordTest(false, "a", "a", "admin"), false, "and still needs the permission");
    assert.equal(canRecordTest(false, "a", "b"), false);
  });
  it("only submitted or approved versions can be tested", () => {
    for (const state of ["submitted", "approved"]) assert.equal(testableState(state), true);
    for (const state of ["editing", "changes_requested", "rejected", "superseded"]) assert.equal(testableState(state), false);
  });
  it("labels are written out as words", () => {
    assert.equal(labelText({ reviewed: true, tested: false }), "Reviewed · Not tested");
    assert.equal(labelText({ reviewed: true, tested: true }), "Reviewed · Tested");
  });
});

describe("earlier submissions", () => {
  it("are marked as no longer counting, and the current one is not marked", () => {
    assert.equal(recordNote(true), "");
    assert.match(recordNote(false), /no longer counts/);
  });
});

describe("errors", () => {
  it("maps each database code to a fixed key the pages can show", () => {
    assert.equal(testErrorKey(new Error("ERROR: prompy_test_future")), "test_future");
    assert.equal(testErrorKey(new Error("ERROR: prompy_test_self")), "test_self");
    assert.equal(testErrorKey(new Error("ERROR: prompy_test_stale")), "test_stale");
    assert.equal(testErrorKey(new Error("other")), null);
    for (const key of Object.keys(TEST_ERRORS)) assert.ok(Object.hasOwn(STAFF_ERRORS, key), key);
  });
});
