import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEMO_OUTPUT_IMAGES, cardOutputImage, demoOutputImage } from "@/lib/discovery/output-image";

const demos = DEMO_OUTPUT_IMAGES as readonly string[];

describe("demoOutputImage", () => {
  it("returns one of the demo outputs", () => {
    for (const id of ["", "a", "00000000-0000-0000-0000-000000000000"]) {
      assert.ok(demos.includes(demoOutputImage(id)));
    }
  });

  it("gives the same prompt the same demo output every time", () => {
    assert.equal(demoOutputImage("prompt-42"), demoOutputImage("prompt-42"));
  });

  it("spreads prompts across every demo output", () => {
    const seen = new Set(Array.from({ length: 200 }, (_, i) => demoOutputImage(`prompt-${i}`)));
    assert.equal(seen.size, demos.length);
  });
});

describe("cardOutputImage", () => {
  it("prefers the prompt's own output image", () => {
    assert.equal(cardOutputImage("p1", "https://res.cloudinary.com/x/out.png"), "https://res.cloudinary.com/x/out.png");
  });

  it("falls back to the demo output when there is no safe image", () => {
    for (const url of [null, undefined, "", "http://example.com/a.png", "javascript:alert(1)", "/images/a.webp"]) {
      assert.equal(cardOutputImage("p1", url), demoOutputImage("p1"));
    }
  });
});

it("quotes CSS image paths containing parentheses and escapes string delimiters", async () => {
  const { cssImageUrl } = await import("@/lib/discovery/output-image");
  assert.equal(cssImageUrl("https://example.com/image(1).png"), 'url("https://example.com/image(1).png")');
  assert.equal(cssImageUrl('https://example.com/a"b\\c.png'), 'url("https://example.com/a\\22 b\\5c c.png")');
});
