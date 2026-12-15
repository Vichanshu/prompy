import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { collapseDiff, diffLines, hasChanges, MAX_DIFF_LINES } from "@/lib/review/diff";
import { approveSchema, cleanNote, isBlank, NOTE_MAX, rejectSchema, requestChangesSchema, reviewErrorKey, REVIEW_ERRORS } from "@/lib/review/decision";
import { decodeCursor, encodeCursor, isOverdue, parseQueueFilters, queueQuery, waitingLabel } from "@/lib/review/queue";

const ID = "01a27a23-49d4-7e61-8fef-08ef1b654c6c";

describe("line diff", () => {
  it("marks added, removed and unchanged lines", () => {
    const out = diffLines("a\nb\nc", "a\nB\nc\nd")!;
    assert.deepEqual(out.map((line) => `${line.kind}:${line.text}`), ["same:a", "remove:b", "add:B", "same:c", "add:d"]);
  });
  it("reports no change for equal text and handles empty sides", () => {
    assert.equal(hasChanges(diffLines("x\ny", "x\ny")!), false);
    assert.deepEqual(diffLines("", "a")!.map((l) => l.kind), ["add"]);
    assert.deepEqual(diffLines("a", "")!.map((l) => l.kind), ["remove"]);
    assert.deepEqual(diffLines("", ""), []);
  });
  it("treats Windows and Unix line endings the same", () => {
    assert.equal(hasChanges(diffLines("a\r\nb", "a\nb")!), false);
  });
  it("gives up on text over the cap instead of freezing", () => {
    const big = Array.from({ length: MAX_DIFF_LINES + 1 }, (_, i) => `line ${i}`).join("\n");
    assert.equal(diffLines(big, "x"), null);
    assert.equal(diffLines("x", big), null);
  });
  it("keeps text exactly as given, so it can only be shown as text", () => {
    const out = diffLines("<script>alert(1)</script>", "<b>")!;
    assert.deepEqual(out.map((l) => l.text), ["<script>alert(1)</script>", "<b>"]);
  });
  it("hides long unchanged stretches but keeps context around changes", () => {
    const before = Array.from({ length: 30 }, (_, i) => `l${i}`).join("\n");
    const after = before.replace("l15", "CHANGED");
    const blocks = collapseDiff(diffLines(before, after)!, 2);
    assert.deepEqual(blocks.map((b) => b.kind), ["skipped", "lines", "skipped"]);
    const shown = blocks.filter((b) => b.kind === "lines").flatMap((b) => (b.kind === "lines" ? b.lines : []));
    assert.equal(shown.length, 6, "2 before, the remove and the add, 2 after");
  });
});

describe("queue filters", () => {
  it("falls back to everything for missing or odd values", () => {
    assert.deepEqual(parseQueueFilters({}), { kind: "all", access: "all", hub: null, after: null });
    assert.deepEqual(parseQueueFilters({ kind: "evil", access: ["x"], hub: "", after: "nope" }), { kind: "all", access: "all", hub: null, after: null });
  });
  it("reads valid filters, taking the first of a repeated value", () => {
    const f = parseQueueFilters({ kind: ["update", "new"], access: "paid", hub: " Students " });
    assert.deepEqual([f.kind, f.access, f.hub], ["update", "paid", "Students"]);
    assert.equal(parseQueueFilters({ hub: "x".repeat(81) }).hub, null);
  });
  it("round-trips a cursor and refuses a forged one", () => {
    const cursor = { at: "2026-12-15T10:00:00.000Z", id: ID };
    assert.deepEqual(decodeCursor(encodeCursor(cursor)), cursor);
    assert.equal(decodeCursor(Buffer.from(JSON.stringify({ at: "x'; DROP TABLE x;--", id: ID })).toString("base64url")), null);
    assert.equal(decodeCursor(Buffer.from(JSON.stringify({ ...cursor, extra: 1 })).toString("base64url")), null);
    assert.equal(decodeCursor(Buffer.from(JSON.stringify({ at: cursor.at, id: "1 OR 1=1" })).toString("base64url")), null);
    assert.equal(decodeCursor("a".repeat(500)), null);
    assert.equal(decodeCursor(undefined), null);
  });
  it("builds a query string without defaults", () => {
    assert.equal(queueQuery({ kind: "all", access: "all", hub: null }), "");
    assert.equal(queueQuery({ kind: "update", access: "paid", hub: "Students" }), "?kind=update&access=paid&hub=Students");
  });
  it("says how long something has waited and flags old ones", () => {
    const now = new Date("2026-12-15T12:00:00Z");
    const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000);
    assert.equal(waitingLabel(ago(0), now), "just now");
    assert.equal(waitingLabel(ago(5), now), "5 min");
    assert.equal(waitingLabel(ago(60), now), "1 hour");
    assert.equal(waitingLabel(ago(180), now), "3 hours");
    assert.equal(waitingLabel(ago(60 * 24 * 3), now), "3 days");
    assert.equal(waitingLabel(null, now), "-");
    assert.equal(isOverdue(ago(60 * 47), now), false);
    assert.equal(isOverdue(ago(60 * 49), now), true);
  });
});

describe("decision forms", () => {
  it("approve takes an optional note and refuses extra keys", () => {
    assert.ok(approveSchema.safeParse({ revisionId: ID }).success);
    assert.equal(approveSchema.safeParse({ revisionId: "not-a-uuid" }).success, false);
    assert.equal(approveSchema.safeParse({ revisionId: ID, note: "x".repeat(NOTE_MAX + 1) }).success, false);
    assert.equal(approveSchema.safeParse({ revisionId: ID, reviewer: "someone-else" }).success, false, "the reviewer is never taken from the form");
  });
  it("request changes caps both notes", () => {
    assert.ok(requestChangesSchema.safeParse({ revisionId: ID, note: "Add an example." }).success);
    assert.equal(requestChangesSchema.safeParse({ revisionId: ID, note: "ok", internalNote: "x".repeat(NOTE_MAX + 1) }).success, false);
  });
  it("reject needs the explicit confirmation", () => {
    assert.equal(rejectSchema.safeParse({ revisionId: ID, note: "Spam." }).success, false);
    assert.equal(rejectSchema.safeParse({ revisionId: ID, note: "Spam.", confirm: "no" }).success, false);
    assert.ok(rejectSchema.safeParse({ revisionId: ID, note: "Spam.", confirm: "yes" }).success);
  });
  it("trims notes and sends an empty optional one as null", () => {
    assert.equal(cleanNote("  hi  "), "hi");
    assert.equal(cleanNote("   "), null);
    assert.ok(isBlank(" \n "));
  });
  it("maps every database review error to a fixed message", () => {
    assert.equal(reviewErrorKey(new Error("ERROR: prompy_review_stale")), "review_stale");
    assert.equal(reviewErrorKey(new Error("prompy_review_self")), "review_self");
    assert.equal(reviewErrorKey(new Error("prompy_review_note_required")), "review_note_required");
    assert.equal(reviewErrorKey(new Error("connection reset")), null);
    for (const message of Object.values(REVIEW_ERRORS)) assert.ok(message.length > 10);
  });
});

import { changedFields, readPlaceholders, type Comparable } from "@/lib/review/changes";

describe("what changed in an update", () => {
  const base: Comparable = {
    title: "Meal plan", summary: "Plans a week", hubName: "Students", tags: "food", language: "en", intendedUse: "", requirements: "",
    usageInstructions: "", limitations: "", attribution: null, lockedPreview: null, bestModel: "Claude", access: "free", priceMinor: null, currency: null,
  };
  it("lists only the fields that differ", () => {
    assert.deepEqual(changedFields(base, base), []);
    const changes = changedFields(base, { ...base, title: "Meal planner", access: "paid", priceMinor: 9900, currency: "INR", attribution: "Me" });
    assert.deepEqual(changes.map((c) => c.label), ["Title", "Attribution", "Access", "Price (minor units)"]);
    assert.equal(changes[0].after, "Meal planner");
    assert.equal(changes[1].before, "(empty)");
  });
  it("keeps only well-formed placeholders from member-written JSON", () => {
    assert.deepEqual(readPlaceholders("nope"), []);
    assert.deepEqual(readPlaceholders([{ key: "people", label: "People", hint: 5, example: "4" }, "x", null, { label: "no key" }]), [
      { key: "people", label: "People", hint: "", example: "4" },
    ]);
    assert.equal(readPlaceholders(Array.from({ length: 80 }, () => ({ key: "k" }))).length, 50);
  });
});
