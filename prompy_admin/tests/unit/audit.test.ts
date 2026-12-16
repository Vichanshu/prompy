import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { AUDIT_CSV_HEADER, csvCell, csvRow, toCsv } from "@/lib/audit/csv";
import { auditHref, auditQuery, decodeAuditCursor, decodeEventCursor, encodeAuditCursor, encodeEventCursor, parseAuditFilters } from "@/lib/audit/filters";
import { actionLabel, eventLabel, KNOWN_ACTIONS } from "@/lib/audit/labels";
import { describeData, summarizeData } from "@/lib/audit/redact";

describe("audit filters", () => {
  it("accepts sensible values and trims them", () => {
    const f = parseAuditFilters({ actor: " alice_1 ", action: "review.approve", targetType: "prompt_revision", targetId: "01a27a23-49d4", from: "2026-12-01", to: "2026-12-15" });
    assert.deepEqual([f.actor, f.action, f.targetType, f.targetId], ["alice_1", "review.approve", "prompt_revision", "01a27a23-49d4"]);
    assert.equal(f.from?.toISOString(), "2026-12-01T00:00:00.000Z");
    assert.equal(f.to?.toISOString(), "2026-12-16T00:00:00.000Z", "the last day is included: the end is the start of the next day");
  });
  it("drops anything odd instead of passing it on", () => {
    const f = parseAuditFilters({ actor: "a b", action: "x'; drop", targetType: "Prompt Type", targetId: "has space", from: "2026-13-40", to: "yesterday" });
    assert.deepEqual([f.actor, f.action, f.targetType, f.targetId, f.from, f.to], [null, null, null, null, null, null]);
    assert.equal(parseAuditFilters({ from: "2026-02-30" }).from, null, "a day that does not exist");
    assert.equal(parseAuditFilters({ actor: "x".repeat(65) }).actor, null);
    assert.equal(parseAuditFilters({ actor: ["alice", "bob"] }).actor, "alice", "the first of a repeated value");
  });
  it("round-trips cursors and refuses forged ones", () => {
    const at = "2026-12-15T10:00:00.000Z";
    assert.deepEqual(decodeAuditCursor(encodeAuditCursor({ at, id: "123" })), { at, id: "123" });
    assert.equal(decodeAuditCursor(encodeAuditCursor({ at, id: "1 OR 1=1" })), null);
    assert.equal(decodeAuditCursor(encodeAuditCursor({ at: "x", id: "1" })), null);
    assert.equal(decodeAuditCursor("a".repeat(300)), null);
    const id = "01a27a23-49d4-7e61-8fef-08ef1b654c6c";
    assert.deepEqual(decodeEventCursor(encodeEventCursor({ at, id })), { at, id });
    assert.equal(decodeEventCursor(encodeEventCursor({ at, id: "5" })), null);
  });
  it("builds query strings and trail links without empty values", () => {
    assert.equal(auditQuery({}), "");
    assert.equal(auditQuery({ action: "staff.invite", fromText: "2026-12-01" }, { tab: "sign-in" }), "?action=staff.invite&from=2026-12-01&tab=sign-in");
    assert.equal(auditHref("prompt", "abc 1"), "/audit?targetType=prompt&targetId=abc+1");
  });
});

describe("labels", () => {
  it("names every action the system writes, and shows unknown ones as they are", () => {
    for (const action of ["review.approve", "review.request_changes", "review.reject", "moderation.archive", "moderation.restore", "revision.body_view", "search.reindex", "search.retry_failed", "staff.invite", "staff.set_role", "staff.remove", "staff.disable", "staff.enable", "staff.revoke_sessions", "staff.reissue_invite", "staff.bootstrap", "audit.export", "user.view", "user.ban", "user.unban", "user.sign_out", "user.set_official"]) {
      assert.ok(KNOWN_ACTIONS.includes(action), action);
      assert.notEqual(actionLabel(action), action);
    }
    assert.equal(actionLabel("future.thing"), "future.thing");
    assert.equal(eventLabel("sign_in"), "Signed in");
    assert.equal(eventLabel("brand_new"), "brand_new");
  });
});

describe("showing the details", () => {
  it("hides anything that looks like a secret, at any depth", () => {
    const text = describeData({ reason: "spam", token: "abc", nested: { apiKey: "k", passwordHash: "h", fine: 1 }, list: [{ otp: "123456" }] });
    for (const leaked of ["abc", "\"k\"", "\"h\"", "123456"]) assert.ok(!text.includes(leaked), leaked);
    assert.ok(text.includes("spam") && text.includes("[hidden]") && text.includes("\"fine\": 1"));
  });
  it("cuts long text and deep nesting, and handles empty data", () => {
    assert.ok(describeData({ note: "x".repeat(2000) }).length < 600);
    assert.ok(describeData({ a: { b: { c: { d: { e: { f: { g: { h: 1 } } } } } } } }).includes("[too deep]"));
    assert.equal(describeData({}), "(no details)");
    assert.equal(describeData(null), "(no details)");
    assert.equal(summarizeData({}), "");
    assert.ok(summarizeData({ note: "y".repeat(500) }).length <= 121);
  });
  it("keeps markup as plain text (the page escapes it)", () => {
    assert.ok(describeData({ note: "<script>alert(1)</script>" }).includes("<script>"));
  });
});

describe("CSV", () => {
  it("quotes commas, quotes and line breaks", () => {
    assert.equal(csvCell('say "hi", ok\nbye'), '"say ""hi"", ok\nbye"');
    assert.equal(csvCell(null), "");
    assert.equal(csvCell(new Date("2026-12-15T10:00:00Z")), "2026-12-15T10:00:00.000Z");
  });
  it("defuses spreadsheet formulas", () => {
    for (const dangerous of ["=1+1", "+cmd", "-2", "@SUM(A1)", "\tx", "\rx"]) assert.ok(csvCell(dangerous).replace(/^"/, "").startsWith("'"), dangerous);
    assert.equal(csvCell("safe=1"), "safe=1");
  });
  it("writes a header and CRLF rows", () => {
    const csv = toCsv(AUDIT_CSV_HEADER, [["a", "b", "c", "d", "e", "f", "g"]]);
    assert.equal(csv.split("\r\n").length, 3);
    assert.equal(csvRow(["x", 1]), "x,1");
  });
});
