import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { blurFiller, GUEST_MAX_CHARS, guestPreview, MAX_BLUR_CHARS } from "@/lib/prompt-detail/guest-preview";
import { readLevel } from "@/lib/prompt-detail/access";
import { toPromptDetail, type ListingRow, type RevisionRow } from "@/lib/prompt-detail/serialize";

const LONG = Array.from({ length: 40 }, (_, i) => `Step ${i + 1}: do the {thing_${i}} for {audience} and report back.`).join("\n");

describe("guest preview", () => {
  it("shows at most half of the prompt", () => {
    const { shown } = guestPreview(LONG);
    assert.ok(shown.length > 0);
    assert.ok(shown.length <= LONG.length / 2, `${shown.length} of ${LONG.length}`);
    assert.ok(LONG.startsWith(shown));
  });

  it("never shows more than the character cap, however long the prompt is", () => {
    const huge = "word ".repeat(5000);
    assert.ok(guestPreview(huge).shown.length <= GUEST_MAX_CHARS);
  });

  it("cuts at the end of a line when it can, and never in the middle of a placeholder", () => {
    const { shown } = guestPreview(LONG);
    assert.ok(!shown.endsWith("\n"));
    const open = (shown.match(/\{/g) ?? []).length;
    const close = (shown.match(/\}/g) ?? []).length;
    assert.equal(open, close);
    const text = "Write a letter to {recipient_with_a_long_name} about the {topic} we talked about yesterday afternoon.";
    const cut = guestPreview(text).shown;
    assert.equal((cut.match(/\{/g) ?? []).length, (cut.match(/\}/g) ?? []).length);
  });

  it("shows nothing of a very short prompt rather than all of it", () => {
    assert.equal(guestPreview("Hi").shown.length <= 1, true);
    assert.ok(guestPreview("").hiddenChars >= 120);
  });

  it("asks for a bounded amount of blur", () => {
    for (const text of ["a b", LONG, "x ".repeat(20000)]) {
      const { hiddenChars } = guestPreview(text);
      assert.ok(hiddenChars >= 120 && hiddenChars <= MAX_BLUR_CHARS);
    }
  });

  it("draws filler that is not the prompt: one block character, never letters", () => {
    const filler = blurFiller(300);
    assert.ok(filler.length >= 290);
    assert.match(filler, /^[▒ ]+$/);
    assert.ok(!/[A-Za-z0-9]/.test(filler));
  });

  it("carries nothing but the opening: the result has no field with the rest of the text", () => {
    const result = guestPreview(LONG);
    assert.deepEqual(Object.keys(result).sort(), ["hiddenChars", "shown"]);
    assert.ok(!JSON.stringify(result).includes("Step 40"));
  });
});

describe("what a viewer may read", () => {
  const free = { access: "free" as const, ownerId: "owner", hasActiveEntitlement: false };
  const paid = { access: "paid" as const, ownerId: "owner", hasActiveEntitlement: false };

  it("gives a visitor without an account the preview of a free prompt only", () => {
    assert.equal(readLevel({ ...free, viewerId: null }), "preview");
    assert.equal(readLevel({ ...paid, viewerId: null }), "none");
    assert.equal(readLevel({ ...paid, viewerId: null, hasActiveEntitlement: true }), "none");
  });

  it("gives an account the whole free prompt, and paid only to the owner or a buyer", () => {
    assert.equal(readLevel({ ...free, viewerId: "someone" }), "full");
    assert.equal(readLevel({ ...paid, viewerId: "someone" }), "none");
    assert.equal(readLevel({ ...paid, viewerId: "someone", hasActiveEntitlement: true }), "full");
    assert.equal(readLevel({ ...paid, viewerId: "owner" }), "full");
  });
});

describe("serialized guest view", () => {
  const listing = {
    id: "p1", slug: "plan", type: "prompt", access: "free", priceMinor: null, currency: null, starCount: 3,
    visibility: "public", status: "published", isSeed: false, owner: null,
  } as unknown as ListingRow;
  const revision = {
    id: "r1", version: 1, title: "Plan", summary: "S", language: "en", bestModel: null, hub: null, tags: [], variants: [],
    examples: [], intendedUse: "", requirements: "", usageInstructions: "", limitations: "", attribution: null, lockedPreview: null,
  } as unknown as RevisionRow;

  it("puts only the clipped opening in the page data", () => {
    const preview = guestPreview(LONG);
    const detail = toPromptDetail(
      listing, revision,
      { isOwner: false, entitled: false, unlocked: false, guest: true },
      null, undefined, { main: preview, variants: new Map() },
    );
    assert.equal(detail.guest, true);
    assert.equal(detail.locked, true);
    const serialized = JSON.stringify(detail);
    assert.ok(serialized.includes(preview.shown.slice(0, 20)));
    assert.ok(!serialized.includes("Step 40"));
    assert.equal(detail.versions[0]?.locked, true);
    assert.equal((detail.versions[0] as { text?: string }).text, undefined);
  });
});
