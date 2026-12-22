import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { paidPublishing } from "../../lib/users/eligibility";

const DEFAULT = { minStars: 50, minPublished: 5 };

describe("paid publishing on the user page", () => {
  it("allows either threshold", () => {
    assert.equal(paidPublishing({ stars: 0, publishedFree: 5 }, DEFAULT).allowed, true);
    assert.equal(paidPublishing({ stars: 49, publishedFree: 4 }, DEFAULT).allowed, false);
  });
  it("uses the thresholds from the platform settings", () => {
    const changed = { minStars: 10, minPublished: 2 };
    assert.equal(paidPublishing({ stars: 10, publishedFree: 0 }, changed).allowed, true);
    assert.equal(paidPublishing({ stars: 9, publishedFree: 1 }, changed).allowed, false);
    assert.deepEqual(
      (({ minStars, minPublished }) => ({ minStars, minPublished }))(paidPublishing({ stars: 0, publishedFree: 0 }, changed)),
      changed,
    );
  });
});
