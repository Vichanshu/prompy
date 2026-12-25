import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { collections, findCollection, promptCountLabel } from "@/lib/collections/definitions";
import { collectionWhere } from "@/lib/collections/query";
import { publicPromptWhere } from "@/lib/discovery/listing";

describe("task collection rules", () => {
  it("preserves shared URLs and returns no fallback for an unknown collection", () => {
    for (const slug of ["exam-week", "clearer-workdays", "build-with-care"]) assert.ok(findCollection(slug));
    assert.equal(findCollection("not-a-collection"), undefined);
    assert.equal(findCollection("__proto__"), undefined);
    assert.equal(new Set(collections.map((item) => item.slug)).size, collections.length);
  });

  it("keeps every theme deliberate, with valid nonempty topic rules", () => {
    for (const collection of collections) {
      assert.match(collection.slug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
      assert.ok(collection.title && collection.description && collection.outcome);
      assert.ok(collection.topicTags.length);
      assert.equal(new Set(collection.topicTags).size, collection.topicTags.length);
      for (const tag of collection.topicTags) {
        assert.match(tag, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
        assert.ok(!["planning", "practice", "strategy", "workflow", "chatgpt", "claude", "gemini"].includes(tag), `Cross-task/tool tag ${tag} must not widen ${collection.slug}`);
      }
    }
  });

  it("requires public discovery eligibility as well as a published topic-tag match", () => {
    const now = new Date("2026-12-26T00:00:00Z");
    for (const showSamples of [false, true]) {
      for (const collection of collections) {
        const where = collectionWhere(collection, showSamples, now);
        assert.ok(Array.isArray(where.AND));
        assert.deepEqual(where.AND[0], publicPromptWhere(showSamples, now));
        assert.deepEqual(where.AND[1], {
          publishedRevision: { is: { tags: { some: { tag: { kind: "topic", slug: { in: [...collection.topicTags] } } } } } },
        });
        const json = JSON.stringify(where);
        for (const forbidden of ["body", "lockedPreview", "email", "openRevision"]) assert.ok(!json.includes(`"${forbidden}"`));
      }
    }
  });

  it("uses real singular/plural counts, including an empty collection", () => {
    assert.equal(promptCountLabel(0), "0 prompts");
    assert.equal(promptCountLabel(1), "1 prompt");
    assert.equal(promptCountLabel(12), "12 prompts");
  });
});
