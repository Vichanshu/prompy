import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { paidPublishing } from "../../lib/users/eligibility";

describe("paid publishing on the user page", () => {
  it("allows either threshold and reads the settings", () => {
    assert.equal(paidPublishing({ stars: 0, publishedFree: 5 }, {}).allowed, true);
    assert.equal(paidPublishing({ stars: 49, publishedFree: 4 }, {}).allowed, false);
    assert.equal(paidPublishing({ stars: 10, publishedFree: 0 }, { PAID_MIN_STARS: "10" }).allowed, true);
    assert.equal(paidPublishing({ stars: 0, publishedFree: 0 }, { PAID_MIN_PROMPTS: "bad" }).minPublished, 5);
  });
});
