import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  findOptionIndexByValue,
  nextOptionIndex,
  typeaheadOptionIndex,
} from "@/lib/ui/select-state";

describe("designer select navigation", () => {
  const options = [
    { value: "newest", label: "Recommended (newest)" },
    { value: "stars", label: "Most starred" },
    { value: "free", label: "Free" },
    { value: "paid", label: "Paid" },
  ];

  it("wraps arrow keys and jumps to Home/End", () => {
    assert.equal(nextOptionIndex(4, 0, "ArrowDown"), 1);
    assert.equal(nextOptionIndex(4, 3, "ArrowDown"), 0);
    assert.equal(nextOptionIndex(4, 0, "ArrowUp"), 3);
    assert.equal(nextOptionIndex(4, 2, "Home"), 0);
    assert.equal(nextOptionIndex(4, 1, "End"), 3);
    assert.equal(nextOptionIndex(0, 0, "ArrowDown"), -1);
  });

  it("resolves selected option index by value with safe fallback", () => {
    assert.equal(findOptionIndexByValue(options, "free"), 2);
    assert.equal(findOptionIndexByValue(options, "unknown"), 0);
  });

  it("matches next type-ahead option wrapping around", () => {
    assert.equal(typeaheadOptionIndex(options, "m", 0), 1);
    assert.equal(typeaheadOptionIndex(options, "f", 1), 2);
    assert.equal(typeaheadOptionIndex(options, "r", 2), 0);
    assert.equal(typeaheadOptionIndex(options, "z", 0), -1);
    assert.equal(typeaheadOptionIndex(options, "ArrowDown", 0), -1);
  });
});
