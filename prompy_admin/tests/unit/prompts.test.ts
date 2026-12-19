import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { availablePromptActions, PROMPT_NOTICES, REASON_MAX, restoreSchema, takedownSchema, type PromptView } from "@/lib/prompts/actions";
import { decodePromptCursor, displayStatus, encodePromptCursor, likePattern, parsePromptFilters, promptQuery, STATUS_FILTERS, STATUS_LABEL } from "@/lib/prompts/filters";
import { messageFor } from "@/lib/review/decision";

const ID = "01a27a23-49d4-7e61-8fef-08ef1b654c6c";

describe("prompt directory filters", () => {
  it("accepts known values and trims the search", () => {
    const f = parsePromptFilters({ q: "  seo  ", status: "taken_down", visibility: "public", access: "paid", hub: "Marketing", seed: "no", ownerBanned: "yes" });
    assert.deepEqual([f.q, f.status, f.visibility, f.access, f.hub, f.seed, f.ownerBanned], ["seo", "taken_down", "public", "paid", "Marketing", "no", true]);
  });
  it("drops anything unknown or out of range", () => {
    const f = parsePromptFilters({ q: "a", status: "deleted", visibility: "secret", access: "gift", seed: "maybe", ownerBanned: "no", hub: "x".repeat(81) });
    assert.deepEqual([f.q, f.status, f.visibility, f.access, f.seed, f.ownerBanned, f.hub], [null, null, null, null, null, false, null]);
    assert.equal(parsePromptFilters({ q: "x".repeat(81) }).q, null);
    assert.equal(parsePromptFilters({ q: "bad\u0000" }).q, null);
    assert.equal(parsePromptFilters({ status: ["published", "draft"] }).status, "published");
  });
  it("has a label for every status filter", () => {
    for (const status of STATUS_FILTERS) assert.ok(STATUS_LABEL[status]);
  });
  it("escapes wildcards in the search", () => {
    assert.equal(likePattern("50%_off\\"), "%50\\%\\_off\\\\%");
  });
  it("round-trips cursors and refuses forged ones", () => {
    const cursor = { at: "2026-12-16T10:00:00.000Z", id: ID };
    assert.deepEqual(decodePromptCursor(encodePromptCursor(cursor)), cursor);
    assert.equal(decodePromptCursor(encodePromptCursor({ at: "x", id: ID })), null);
    assert.equal(decodePromptCursor(encodePromptCursor({ at: cursor.at, id: "1 OR 1=1" })), null);
    assert.equal(decodePromptCursor("a".repeat(300)), null);
  });
  it("builds a query string without empty values", () => {
    assert.equal(promptQuery(parsePromptFilters({})), "");
    assert.equal(promptQuery(parsePromptFilters({ q: "ab", status: "published", ownerBanned: "yes" })), "?q=ab&status=published&ownerBanned=yes");
  });
  it("tells an owner's archive from a staff takedown", () => {
    assert.equal(displayStatus("archived", true), "taken_down");
    assert.equal(displayStatus("archived", false), "archived");
    assert.equal(displayStatus("published", false), "published");
    assert.equal(displayStatus("changes_requested", false), "changes_requested");
  });
});

describe("takedown and restore", () => {
  const live: PromptView = { promptId: ID, ownerId: "owner", status: "published", staffTakedown: false, visibility: "public", hasLiveVersion: true };
  const down: PromptView = { ...live, status: "archived", staffTakedown: true };
  const reviewer = { userId: "r1", role: "reviewer" as const };
  const admin = { userId: "a1", role: "admin" as const };

  it("a reviewer can take down a published prompt but never restore", () => {
    assert.deepEqual(availablePromptActions(reviewer, live), { takedown: true, restore: false });
    assert.deepEqual(availablePromptActions(reviewer, down), { takedown: false, restore: false });
  });
  it("an admin can restore a staff takedown, not an owner's own archive", () => {
    assert.deepEqual(availablePromptActions(admin, down), { takedown: false, restore: true });
    assert.deepEqual(availablePromptActions(admin, { ...down, staffTakedown: false }), { takedown: false, restore: false });
  });
  it("nothing for prompts in other states, and never on your own prompt", () => {
    for (const status of ["draft", "submitted", "changes_requested", "rejected"]) assert.deepEqual(availablePromptActions(admin, { ...live, status }), { takedown: false, restore: false }, status);
    assert.deepEqual(availablePromptActions(reviewer, { ...live, ownerId: reviewer.userId }), { takedown: false, restore: false });
    assert.equal(availablePromptActions(admin, { ...down, hasLiveVersion: false }).restore, false);
    assert.equal(availablePromptActions(admin, { ...down, visibility: "private" }).restore, false);
    assert.deepEqual(availablePromptActions({ userId: "x", role: null }, live), { takedown: false, restore: false });
  });
  it("takedown needs a reason and the confirmation; the actor is never a field", () => {
    const ok = { target: ID, reason: "Copied from a paid course", confirm: "yes" };
    assert.ok(takedownSchema.safeParse(ok).success);
    assert.equal(takedownSchema.safeParse({ ...ok, reason: "   " }).success, false);
    assert.equal(takedownSchema.safeParse({ ...ok, reason: "x".repeat(REASON_MAX + 1) }).success, false);
    assert.equal(takedownSchema.safeParse({ ...ok, confirm: "no" }).success, false);
    assert.equal(takedownSchema.safeParse({ ...ok, target: "not-a-uuid" }).success, false);
    assert.equal(takedownSchema.safeParse({ ...ok, actor: "someone" }).success, false);
    const version = "0123456789abcdef0123456789abcdef";
    assert.ok(restoreSchema.safeParse({ target: ID, takedownVersion: version, confirm: "yes" }).success);
    assert.equal(restoreSchema.safeParse({ target: ID, confirm: "yes" }).success, false, "needs the takedown version");
    assert.equal(restoreSchema.safeParse({ target: ID, takedownVersion: "short", confirm: "yes" }).success, false);
    assert.equal(restoreSchema.safeParse({ target: ID, takedownVersion: version }).success, false);
  });
  it("notices are looked up by their own keys only", () => {
    assert.equal(messageFor("__proto__", PROMPT_NOTICES), undefined);
    assert.equal(messageFor("restored", PROMPT_NOTICES), PROMPT_NOTICES.restored);
  });
});
