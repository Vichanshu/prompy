import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFAULT_PAID_LISTING, paidEligibility } from "@/lib/publishing/eligibility";

const allowed = (stars: number, published: number) => paidEligibility({ stars, published }, DEFAULT_PAID_LISTING).allowed;

describe("who may publish paid prompts", () => {
  it("needs 50 stars or 5 approved free prompts", () => {
    assert.equal(allowed(49, 4), false);
    assert.equal(allowed(50, 0), true);
    assert.equal(allowed(0, 5), true);
  });

  it("uses the thresholds it is given", () => {
    assert.equal(paidEligibility({ stars: 10, published: 0 }, { minStars: 10, minPublished: 2 }).allowed, true);
    assert.equal(paidEligibility({ stars: 9, published: 1 }, { minStars: 10, minPublished: 2 }).allowed, false);
  });
});
