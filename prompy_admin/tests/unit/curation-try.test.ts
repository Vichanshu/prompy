import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { TRY_LINK_LIMIT, TRY_TARGETS, tryUrl } from "@/lib/curation/try";

describe("try links", () => {
  it("only point at https chat sites", () => {
    for (const target of TRY_TARGETS) assert.equal(new URL(target.base).protocol, "https:");
  });

  it("put the prompt in the q value, encoded", () => {
    const text = "Plan {days} days & keep it short?\nThanks";
    const claude = TRY_TARGETS.find((entry) => entry.id === "claude");
    assert.ok(claude);
    const result = tryUrl(claude, text);
    assert.equal(result.prefilled, true);
    assert.equal(new URL(result.href).searchParams.get("q"), text);
  });

  it("opens the bare site when the prompt is too long for a link", () => {
    const result = tryUrl(TRY_TARGETS[0], "a".repeat(TRY_LINK_LIMIT + 1));
    assert.equal(result.prefilled, false);
    assert.equal(result.href, new URL(TRY_TARGETS[0].base).href);
  });
});
