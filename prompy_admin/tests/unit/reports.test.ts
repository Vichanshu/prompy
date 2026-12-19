import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { can } from "@/lib/auth/permissions";
import { STAFF_ERRORS } from "@/lib/server/auth/staff-admin";
import { bulkDismissSchema, bulkNotice, BULK_MAX, canResolve, isReportId, isReporterId, NOTE_MAX, parseReportFilters, reasonLabel, REPORT_ERRORS, reportErrorKey, reportQuery, resolveSchema } from "@/lib/reports/rules";

const ID = "0193a5b2-7c3d-7e11-8a42-5b1f0c9d2e77";
const WHEN = "2026-12-17T10:30:00.123Z";

describe("filters", () => {
  it("defaults to the open tab, any reason, first page", () => {
    assert.deepEqual(parseReportFilters({}), { status: "open", reason: null, offset: 0 });
  });
  it("ignores anything unexpected instead of failing", () => {
    assert.deepEqual(parseReportFilters({ status: "__proto__", reason: ["spam", "x"], offset: "-4" }), { status: "open", reason: "spam", offset: 0 });
    assert.deepEqual(parseReportFilters({ status: "dismissed", reason: "nope", offset: "100" }), { status: "dismissed", reason: null, offset: 100 });
  });
  it("builds a short address and drops defaults", () => {
    assert.equal(reportQuery({ status: "open", reason: null, offset: 0 }), "");
    assert.equal(reportQuery({ status: "actioned", reason: "copied", offset: 50 }), "?status=actioned&reason=copied&offset=50");
    assert.equal(reportQuery({ status: "actioned", reason: null, offset: 50 }, 0), "?status=actioned");
  });
  it("shows an unknown stored reason as it is", () => {
    assert.equal(reasonLabel("copied"), "Copied");
    assert.equal(reasonLabel("future_reason"), "future_reason");
  });
});

describe("resolve form", () => {
  const good = { target: ID, status: "dismissed", note: "  Not a problem.  ", expected: WHEN };
  it("accepts a note and trims it", () => {
    assert.equal(resolveSchema.parse(good).note, "Not a problem.");
  });
  it("requires a note of at most 2,000 characters", () => {
    assert.equal(resolveSchema.safeParse({ ...good, note: "   " }).success, false);
    assert.equal(resolveSchema.safeParse({ ...good, note: "x".repeat(NOTE_MAX) }).success, true);
    assert.equal(resolveSchema.safeParse({ ...good, note: "x".repeat(NOTE_MAX + 1) }).success, false);
  });
  it("allows only the two resolutions, and no extra fields (the actor is never a field)", () => {
    assert.equal(resolveSchema.safeParse({ ...good, status: "open" }).success, false);
    assert.equal(resolveSchema.safeParse({ ...good, actor: "someone" }).success, false);
    assert.equal(resolveSchema.safeParse({ ...good, expected: "yesterday" }).success, false);
  });
});

describe("bulk dismiss form", () => {
  const good = { reporter: "user_1", note: "Spam run.", ids: `${ID},${ID.replace("0193", "0194")}`, confirm: "yes" };
  it("splits the listed ids", () => {
    assert.equal(bulkDismissSchema.parse(good).ids.length, 2);
  });
  it("takes at most 50 and needs the confirmation", () => {
    const many = (n: number) => Array.from({ length: n }, () => ID).join(",");
    assert.equal(bulkDismissSchema.safeParse({ ...good, ids: many(BULK_MAX) }).success, true);
    assert.equal(bulkDismissSchema.safeParse({ ...good, ids: many(BULK_MAX + 1) }).success, false);
    assert.equal(bulkDismissSchema.safeParse({ ...good, ids: "" }).success, false);
    assert.equal(bulkDismissSchema.safeParse({ ...good, confirm: "no" }).success, false);
  });
  it("refuses a malformed reporter or id list", () => {
    assert.equal(bulkDismissSchema.safeParse({ ...good, reporter: "a b" }).success, false);
    assert.equal(bulkDismissSchema.safeParse({ ...good, ids: `${ID};drop` }).success, false);
  });
});

describe("address checks", () => {
  it("accepts canonical ids only", () => {
    assert.equal(isReportId(ID), true);
    assert.equal(isReportId("-".repeat(36)), false);
    assert.equal(isReporterId("abc_DEF-123"), true);
    assert.equal(isReporterId("../x"), false);
    assert.equal(isReporterId(""), false);
  });
});

describe("who can resolve", () => {
  it("only an open report, and never about your own prompt", () => {
    assert.equal(canResolve({ status: "open", ownerId: "a" }, "b"), true);
    assert.equal(canResolve({ status: "open", ownerId: "a" }, "a"), false);
    assert.equal(canResolve({ status: "open", ownerId: "a" }, "a", "reviewer"), false, "a reviewer never resolves a report on their own prompt");
    assert.equal(canResolve({ status: "open", ownerId: "a" }, "a", "admin"), true, "an admin may");
    assert.equal(canResolve({ status: "open", ownerId: "a" }, "a", "superadmin"), true);
    assert.equal(canResolve({ status: "actioned", ownerId: "a" }, "a", "admin"), false, "a closed report stays closed");
    assert.equal(canResolve({ status: "actioned", ownerId: "a" }, "b"), false);
    assert.equal(canResolve({ status: "open", ownerId: null }, "b"), true);
  });
  it("reviewers resolve; only admins bulk-dismiss", () => {
    assert.equal(can("reviewer", "report.resolve"), true);
    assert.equal(can("reviewer", "report.bulk_dismiss"), false);
    assert.equal(can("admin", "report.bulk_dismiss"), true);
  });
});

describe("errors", () => {
  it("maps each database code to a fixed key with a message", () => {
    for (const [code, key] of [["prompy_report_stale", "report_stale"], ["prompy_report_self", "report_self"], ["prompy_report_note_required", "report_note_required"], ["prompy_report_bulk_size", "report_bulk_size"]] as const) {
      assert.equal(reportErrorKey(new Error(`ERROR: ${code}`)), key);
    }
    assert.equal(reportErrorKey(new Error("something else")), null);
  });
  it("every key is in the staff error table the pages read", () => {
    for (const key of Object.keys(REPORT_ERRORS)) assert.ok(Object.hasOwn(STAFF_ERRORS, key), key);
  });
});

describe("bulk dismiss notice", () => {
  it("says what really happened, not that every listed report was dismissed", () => {
    assert.equal(bulkNotice(3, 3), "bulk_dismissed");
    assert.equal(bulkNotice(3, 2), "bulk_partial");
    assert.equal(bulkNotice(3, 0), "bulk_none");
    assert.equal(bulkNotice(1, 1), "bulk_dismissed");
  });
});
