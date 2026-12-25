// Select-only checks against an already populated database. No seed or mutation.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ quiet: true });
process.env.SHOW_SAMPLE_CONTENT = "false";

const { db } = await import("@/lib/db");
const { collections } = await import("@/lib/collections/definitions");
const { collectionWhere } = await import("@/lib/collections/query");
const { listCollections, listCollectionPrompts } = await import("@/lib/server/collections");
const { parseBrowseParams } = await import("@/lib/discovery/query");
after(() => db.$disconnect());

describe("collections against current published data (read only)", () => {
  it("matches overview counts, previews and full detail results; excludes samples", async () => {
    const summaries = await listCollections();
    for (const definition of collections) {
      const summary = summaries.find((item) => item.slug === definition.slug);
      const page = await listCollectionPrompts(definition, null, 3);
      assert.equal(summary?.total ?? 0, page.total);
      assert.ok(!summary || summary.total > 0, "Empty themes are not discovery cards");
      assert.deepEqual(summary?.previews.map((item) => item.title) ?? [], page.prompts.map((item) => item.title));
      for (const prompt of page.prompts) {
        assert.equal(prompt.isSample, false);
        assert.ok(prompt.tags.some((tag) => definition.topicTags.includes(tag.slug)));
        for (const forbidden of ["body", "email", "lockedPreview"]) assert.ok(!(forbidden in prompt));
      }
      const expectedCount = await db.prompt.count({ where: collectionWhere(definition, false) });
      assert.equal(page.total, expectedCount);
    }
  });

  it("pages through each collection without gaps, duplicates or an artificial cap", async () => {
    for (const definition of collections) {
      const first = await listCollectionPrompts(definition, null, 3);
      let page = first;
      const ids = page.prompts.map((prompt) => prompt.id);
      let pages = 1;
      while (page.nextCursor) {
        assert.ok(pages++ < 1000, "Pagination must terminate");
        const cursor = parseBrowseParams({ sort: "newest", cursor: page.nextCursor }).cursor;
        assert.ok(cursor);
        page = await listCollectionPrompts(definition, cursor, 3);
        ids.push(...page.prompts.map((prompt) => prompt.id));
      }
      assert.equal(ids.length, first.total);
      assert.equal(new Set(ids).size, ids.length);
      if (first.nextCursor) {
        const second = await listCollectionPrompts(definition, parseBrowseParams({ sort: "newest", cursor: first.nextCursor }).cursor, 3);
        assert.ok(second.prevCursor);
        const back = await listCollectionPrompts(definition, parseBrowseParams({ sort: "newest", cursor: second.prevCursor }).cursor, 3);
        assert.deepEqual(back.prompts.map((prompt) => prompt.id), first.prompts.map((prompt) => prompt.id));
      }
    }
  });
});
