import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  LIBRARY_MAX_PAGE_SIZE,
  LIBRARY_PAGE_SIZE,
  decodeCursor,
  encodeCursor,
  isPromptId,
  parseLibraryParams,
  parseLimit,
  parseScope,
} from "@/lib/library/query";
import { describeMissing, missingForReady } from "@/lib/library/readiness";

const ID = "0197a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

describe("library scope and limit", () => {
  it("defaults to private and refuses anything unknown", () => {
    assert.equal(parseScope(undefined), "private");
    assert.equal(parseScope("drafts"), "drafts");
    for (const bad of ["", "all", "PRIVATE", "ready", "starred", ["private"], 1, null]) assert.equal(parseScope(bad), null);
  });

  it("accepts only whole numbers and caps the page size", () => {
    assert.equal(parseLimit(undefined), LIBRARY_PAGE_SIZE);
    assert.equal(parseLimit("5"), 5);
    assert.equal(parseLimit("9999"), LIBRARY_MAX_PAGE_SIZE);
    for (const bad of ["0", "-1", "1.5", "1e3", " 5", "5 ", "abc", "", "00012345", ["5"], 5]) {
      assert.equal(parseLimit(bad), null, String(bad));
    }
  });
});

describe("library cursor", () => {
  const at = new Date("2026-12-13T10:20:30.456Z");

  it("round-trips", () => {
    const decoded = decodeCursor(encodeCursor({ updatedAt: at, id: ID }));
    assert.ok(decoded);
    assert.equal(decoded.updatedAt.getTime(), at.getTime());
    assert.equal(decoded.id, ID);
  });

  it("is absent when not given and invalid when mangled", () => {
    assert.equal(decodeCursor(undefined), undefined);
    const bad: unknown[] = [
      "",
      "!!!",
      "a".repeat(500),
      ["x"],
      b64("nope"),
      b64([]),
      b64(["2026-12-13T10:20:30.456Z"]),
      b64(["yesterday", ID]),
      b64(["2026-12-13T10:20:30.456Z", "not-a-uuid"]),
      b64(["2026-12-13T10:20:30.456Z", ID, "extra"]),
      b64(["2026-13-45T10:20:30.456Z", ID]),
      b64(["2026-02-30T10:20:30.456Z", ID]),
      b64({ 0: "2026-12-13T10:20:30.456Z", 1: ID }),
    ];
    for (const value of bad) assert.equal(decodeCursor(value), null, JSON.stringify(value));
  });
});

describe("library params and ids", () => {
  it("returns a message instead of silently defaulting", () => {
    assert.deepEqual(parseLibraryParams({}), { ok: true, params: { scope: "private", limit: LIBRARY_PAGE_SIZE, cursor: null } });
    assert.equal(parseLibraryParams({ scope: "nope" }).ok, false);
    assert.equal(parseLibraryParams({ limit: "x" }).ok, false);
    assert.equal(parseLibraryParams({ cursor: "x!" }).ok, false);
  });

  it("recognises only UUID prompt ids", () => {
    assert.ok(isPromptId(ID));
    for (const bad of ["", "1", `${ID}x`, `${ID}'; DROP TABLE prompt;--`, undefined, null, 5, [ID]]) {
      assert.equal(isPromptId(bad), false);
    }
  });
});

describe("ready-to-publish rules", () => {
  it("lists what is missing, in a stable order", () => {
    assert.deepEqual(missingForReady({ summary: "", hasBody: false, hasActiveHub: false }), ["summary", "body", "hub"]);
    assert.deepEqual(missingForReady({ summary: "   ", hasBody: true, hasActiveHub: true }), ["summary"]);
    assert.deepEqual(missingForReady({ summary: "ok", hasBody: true, hasActiveHub: true }), []);
  });

  it("words the list for people", () => {
    assert.equal(describeMissing(["hub"]), "a hub");
    assert.equal(describeMissing(["summary", "body"]), "a description and the prompt text");
    assert.equal(describeMissing(["summary", "body", "hub"]), "a description, the prompt text and a hub");
  });
});
