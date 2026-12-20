import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PROMPT_CARD_IMAGES, promptCardImage } from "@/lib/discovery/card-art";

describe("promptCardImage", () => {
  it("returns one of the card images", () => {
    for (const id of ["", "a", "cm4x9prompt", "00000000-0000-0000-0000-000000000000"]) {
      assert.ok((PROMPT_CARD_IMAGES as readonly string[]).includes(promptCardImage(id)));
    }
  });

  it("gives the same prompt the same image every time", () => {
    assert.equal(promptCardImage("prompt-42"), promptCardImage("prompt-42"));
  });

  it("spreads prompts across every image", () => {
    const seen = new Set(Array.from({ length: 200 }, (_, i) => promptCardImage(`prompt-${i}`)));
    assert.equal(seen.size, PROMPT_CARD_IMAGES.length);
  });
});
