import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LIMITS } from "@/lib/drafts/limits";
import { parseDraft } from "@/lib/drafts/validation";

const ok = (input: unknown) => {
  const result = parseDraft(input);
  assert.ok(result.ok, JSON.stringify(!result.ok && result.errors));
  return result.values;
};
const errors = (input: unknown) => {
  const result = parseDraft(input);
  assert.ok(!result.ok, "expected validation errors");
  return result.errors;
};

describe("parseDraft", () => {
  it("needs only a title to save a draft", () => {
    const values = ok({ title: "  My prompt " });
    assert.equal(values.title, "My prompt");
    assert.equal(values.access, "free");
    assert.equal(values.priceMinor, null);
    assert.equal(values.language, "en");
    assert.equal(values.hubSlug, null);
  });

  it("rejects a missing or blank title", () => {
    assert.ok(errors({}).title);
    assert.ok(errors({ title: "   " }).title);
    assert.ok(errors(null).title);
  });

  it("enforces text limits that match the database", () => {
    assert.ok(errors({ title: "x".repeat(LIMITS.title + 1) }).title);
    assert.ok(errors({ title: "t", body: "x".repeat(LIMITS.body + 1) }).body);
    assert.ok(errors({ title: "t", summary: "x".repeat(LIMITS.summary + 1) }).summary);
    ok({ title: "x".repeat(LIMITS.title), body: "x".repeat(LIMITS.body) });
  });

  it("requires a valid price only for paid prompts", () => {
    assert.equal(ok({ title: "t", access: "free", price: "abc" }).priceMinor, null);
    assert.equal(ok({ title: "t", access: "paid", price: "250" }).priceMinor, 25000);
    for (const price of ["", "0", "12.5", "-1", "1000000"]) {
      assert.ok(errors({ title: "t", access: "paid", price }).price, price);
    }
  });

  it("treats anything but 'paid' as free", () => {
    assert.equal(ok({ title: "t", access: "gold" }).access, "free");
  });

  it("limits tags and AI tools and normalises them", () => {
    const many = Array.from({ length: LIMITS.tags + 1 }, (_, i) => `tag ${i}`);
    assert.ok(errors({ title: "t", tags: many }).tags);
    assert.ok(errors({ title: "t", tags: ["x".repeat(LIMITS.tagLength + 1)] }).tags);
    assert.ok(errors({ title: "t", aiTools: Array(LIMITS.aiTools + 1).fill(0).map((_, i) => `t${i}`) }).aiTools);
    assert.deepEqual(ok({ title: "t", tags: ["A b", "a-b"] }).tags, [{ name: "A b", slug: "a-b" }]);
  });

  it("checks hub and language shape", () => {
    assert.ok(errors({ title: "t", hub: "Not A Slug" }).hub);
    assert.ok(errors({ title: "t", language: "english!" }).language);
    assert.equal(ok({ title: "t", hub: "students", language: "hi" }).hubSlug, "students");
  });

  it("does not let a sample input or tool float without an example output", () => {
    assert.ok(errors({ title: "t", exampleInput: "notes" }).exampleOutput);
    assert.ok(errors({ title: "t", exampleModel: "ChatGPT" }).exampleOutput);
    ok({ title: "t", exampleInput: "notes", exampleOutput: "result", exampleModel: "ChatGPT" });
  });

  it("accepts image-only and linked outputs, with optional input, caption and format", () => {
    const image = ok({ title: "Image", exampleImageUrl: " https://images.example/output.webp ", exampleInput: "A fox", exampleKind: "image" });
    assert.equal(image.exampleImageUrl, "https://images.example/output.webp");
    assert.equal(image.exampleOutput, "");
    assert.equal(image.exampleKind, "image");
    const linked = ok({ title: "Site", exampleUrl: "https://example.com", exampleOutput: "A saved demo", exampleKind: "website" });
    assert.equal(linked.exampleUrl, "https://example.com/");
    assert.ok(errors({ title: "t", exampleKind: "video" }).exampleKind);
    assert.ok(errors({ title: "t", exampleKind: "image" }).exampleOutput);
  });

  it("rejects unsafe or malformed output URLs on both fields", () => {
    for (const key of ["exampleImageUrl", "exampleUrl"] as const) {
      for (const value of ["javascript:alert(1)", "data:image/png;base64,abc", "http://example.com/a", "/local.png", "https://user:secret@example.com/a", "https://example.com/a b", "https://example.com/a\nb", "https://", 42, null]) {
        assert.ok(errors({ title: "t", [key]: value })[key], `${key}: ${value}`);
      }
      assert.ok(errors({ title: "t", [key]: "https://example.com/" + "x".repeat(LIMITS.exampleUrl) })[key]);
      const url = "https://example.com/" + "x".repeat(LIMITS.exampleUrl - 20);
      assert.equal(ok({ title: "t", [key]: url })[key], url);
    }
  });

  it("distinguishes legacy omitted media from explicitly cleared fields", () => {
    const legacy = ok({ title: "t", exampleOutput: "Keep the saved screenshot" });
    assert.equal(legacy.exampleImageUrl, undefined);
    assert.equal(legacy.exampleUrl, undefined);
    assert.equal(legacy.exampleKind, undefined);
    const cleared = ok({ title: "t", exampleImageUrl: "", exampleUrl: "", exampleKind: "" });
    assert.equal(cleared.exampleImageUrl, "");
    assert.equal(cleared.exampleUrl, "");
    assert.equal(cleared.exampleKind, "");
  });

  it("ignores wrong types instead of throwing", () => {
    const values = ok({ title: "t", body: 5, tags: "nope", aiTools: [1, "Claude"], summary: {} });
    assert.equal(values.body, "");
    assert.deepEqual(values.tags, []);
    assert.deepEqual(values.aiTools, [{ name: "Claude", slug: "claude" }]);
  });

  it("answers an object or null price with a price error instead of throwing", () => {
    for (const price of [{ toString: null }, { a: 1 }, null, [1], true]) {
      assert.ok(errors({ title: "t", access: "paid", price }).price);
    }
    assert.equal(ok({ title: "t", access: "paid", price: 250 }).priceMinor, 25000);
  });

  it("refuses the same name in tags and AI tools", () => {
    assert.ok(errors({ title: "t", tags: ["ChatGPT"], aiTools: ["chatgpt"] }).aiTools);
    ok({ title: "t", tags: ["study"], aiTools: ["ChatGPT"] });
  });
});

it("defers omitted-media output checks only for an update, and validates the example identity", () => {
  const input = { title: "t", exampleInput: "notes", exampleModel: "A model" };
  assert.equal(parseDraft(input).ok, false);
  assert.equal(parseDraft(input, { allowPreservedMedia: true }).ok, true);
  assert.equal(parseDraft({ ...input, exampleImageUrl: "", exampleUrl: "" }, { allowPreservedMedia: true }).ok, false);
  assert.equal(parseDraft({ title: "t", exampleId: "not-an-id" }).ok, false);
  assert.equal(parseDraft({ title: "t", exampleId: "" }).ok, true);
});
