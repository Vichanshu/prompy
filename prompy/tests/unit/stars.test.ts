import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  optimisticStar,
  parseStarState,
  settledStar,
  STAR_MESSAGES,
  starCountLabel,
  starErrorMessage,
} from "@/lib/stars/state";

describe("star button state", () => {
  it("flips and moves the count by one while the request is out", () => {
    assert.deepEqual(optimisticStar({ starred: false, count: 4 }), { starred: true, count: 5 });
    assert.deepEqual(optimisticStar({ starred: true, count: 5 }), { starred: false, count: 4 });
    // Never shows a negative count, even from a stale starting point.
    assert.deepEqual(optimisticStar({ starred: true, count: 0 }), { starred: false, count: 0 });
  });

  it("ends on the server's answer, keeping the last count when the server has none", () => {
    const guess = { starred: true, count: 5 };
    assert.deepEqual(settledStar(guess, { starred: true, starCount: 9 }), { starred: true, count: 9 });
    assert.deepEqual(settledStar(guess, { starred: false, starCount: null }), { starred: false, count: 5 });
  });

  it("accepts only a well-formed answer", () => {
    assert.deepEqual(parseStarState({ starred: true, starCount: 3 }), { starred: true, starCount: 3 });
    assert.deepEqual(parseStarState({ starred: false, starCount: null }), { starred: false, starCount: null });
    for (const bad of [null, "x", {}, { starred: "yes", starCount: 1 }, { starred: true, starCount: -1 },
      { starred: true, starCount: 1.5 }, { starred: true, starCount: "3" }, { starred: true }]) {
      assert.equal(parseStarState(bad), null, JSON.stringify(bad));
    }
  });

  it("explains failures in plain words", () => {
    assert.equal(starErrorMessage(429, null), STAR_MESSAGES.rateLimited);
    assert.equal(starErrorMessage(404, { error: "Prompt not found." }), "Prompt not found.");
    assert.equal(starErrorMessage(500, { error: "" }), STAR_MESSAGES.failed);
    assert.equal(starErrorMessage(502, "<html>"), STAR_MESSAGES.failed);
    assert.ok(starErrorMessage(400, { error: "x".repeat(1000) }).length <= 200);
  });

  it("labels counts", () => {
    assert.equal(starCountLabel(1), "1 star");
    assert.equal(starCountLabel(0), "0 stars");
    assert.equal(starCountLabel(12000), "12,000 stars");
  });
});
