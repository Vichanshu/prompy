import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { banLabel, decodeUserCursor, encodeUserCursor, initials, likePattern, parseUserFilters, userQuery } from "@/lib/users/filters";

describe("user directory filters", () => {
  it("accepts known values and trims the search", () => {
    const f = parseUserFilters({ q: "  alice  ", role: "admin", ban: "expired", verified: "no", method: "google", published: "yes", from: "2026-12-01", to: "2026-12-15" });
    assert.deepEqual([f.q, f.role, f.ban, f.verified, f.method, f.published], ["alice", "admin", "expired", "no", "google", true]);
    assert.equal(f.from?.toISOString(), "2026-12-01T00:00:00.000Z");
    assert.equal(f.to?.toISOString(), "2026-12-16T00:00:00.000Z", "the last day is included");
  });

  it("drops anything unknown or out of range", () => {
    const f = parseUserFilters({ q: "a", role: "root", ban: "maybe", verified: "x", method: "facebook", published: "no", from: "2026-02-30", to: "soon" });
    assert.deepEqual([f.q, f.role, f.ban, f.verified, f.method, f.published, f.from, f.to], [null, null, null, null, null, false, null, null]);
    assert.equal(parseUserFilters({ q: "x".repeat(81) }).q, null, "search is capped at 80 characters");
    assert.equal(parseUserFilters({ q: "ab" }).q, "ab", "two characters is enough");
    assert.equal(parseUserFilters({ q: "bad\u0000text" }).q, null, "control characters");
    assert.equal(parseUserFilters({ role: ["reviewer", "admin"] }).role, "reviewer", "the first of a repeated value");
  });

  it("escapes wildcards so typed % and _ are literal", () => {
    assert.equal(likePattern("100%_a\\b"), "%100\\%\\_a\\\\b%");
    assert.equal(likePattern("plain"), "%plain%");
  });

  it("round-trips cursors and refuses forged ones", () => {
    const cursor = { at: "2026-12-15T10:00:00.000Z", id: "user_123" };
    assert.deepEqual(decodeUserCursor(encodeUserCursor(cursor)), cursor);
    assert.equal(decodeUserCursor(encodeUserCursor({ at: "x", id: "a" })), null);
    assert.equal(decodeUserCursor(encodeUserCursor({ at: cursor.at, id: "" })), null);
    assert.equal(decodeUserCursor("a".repeat(300)), null);
    assert.equal(decodeUserCursor(Buffer.from(JSON.stringify({ ...cursor, extra: 1 })).toString("base64url")), null);
  });

  it("builds a query string without empty values", () => {
    const f = parseUserFilters({});
    assert.equal(userQuery(f), "");
    assert.equal(userQuery(parseUserFilters({ q: "bo", published: "yes", from: "2026-12-01" })), "?q=bo&published=yes&from=2026-12-01");
  });
});

describe("how a user is described", () => {
  it("names the three ban states", () => {
    assert.equal(banLabel(false, false, null), "Not banned");
    assert.equal(banLabel(true, true, null), "Banned (no end date)");
    assert.match(banLabel(true, true, new Date("2027-01-02T03:04:00Z")), /^Banned until 2027-01-02 03:04 UTC$/);
    assert.equal(banLabel(true, false, new Date("2020-01-01T00:00:00Z")), "Ban expired");
  });
  it("makes initials without loading an image", () => {
    assert.equal(initials("ada lovelace"), "AL");
    assert.equal(initials("Prompy"), "P");
    assert.equal(initials(""), "?");
    assert.equal(initials(null), "?");
  });
});
