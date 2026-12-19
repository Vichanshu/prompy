import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFAULT_PAID_LISTING, paidEligibility, readPaidListingPolicy } from "@/lib/publishing/eligibility";

const allowed = (stars: number, published: number) => paidEligibility({ stars, published }, DEFAULT_PAID_LISTING).allowed;

describe("who may publish paid prompts", () => {
  it("needs 50 stars or 5 approved free prompts", () => {
    assert.equal(allowed(49, 4), false);
    assert.equal(allowed(50, 0), true);
    assert.equal(allowed(0, 5), true);
  });

  it("takes other numbers from the environment and keeps defaults for bad values", () => {
    assert.deepEqual(readPaidListingPolicy({ PAID_MIN_STARS: "10", PAID_MIN_PROMPTS: "2" }), { minStars: 10, minPublished: 2 });
    for (const bad of ["", "-1", "1.5", "many"]) assert.deepEqual(readPaidListingPolicy({ PAID_MIN_STARS: bad }), DEFAULT_PAID_LISTING, bad);
  });
});
