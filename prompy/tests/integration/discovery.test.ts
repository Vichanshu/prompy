// Needs a migrated database seeded with: npm run db:seed -- --samples --owner=<email>
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ quiet: true });
process.env.SHOW_SAMPLE_CONTENT = "true";

const { db } = await import("@/lib/db");
const { listFilterOptions, listHubs, listPublicPrompts } = await import("@/lib/server/discovery");
const { parseBrowseParams } = await import("@/lib/discovery/query");

const query = (search = "") => parseBrowseParams(new URLSearchParams(search));
const withCursor = (sort: string, cursor: string) =>
  query(`sort=${sort}&cursor=${cursor}`);

after(() => db.$disconnect());

describe("discovery against the database", () => {
  it("lists hubs with counts", async () => {
    const hubs = await listHubs();
    assert.ok(hubs.length >= 8);
    assert.ok(hubs.reduce((sum, hub) => sum + hub.promptCount, 0) > 0);
  });

  it("never returns prompt text or locked previews, even for paid prompts", async () => {
    const page = await listPublicPrompts(query("access=paid"));
    assert.ok(page.prompts.length > 0);
    const json = JSON.stringify(page);
    assert.ok(!json.includes("full text is not part of the demo catalog"));
    assert.ok(!json.includes("reserved for entitled buyers"));
    for (const prompt of page.prompts) {
      assert.equal(prompt.access, "paid");
      assert.ok((prompt.priceMinor ?? 0) > 0);
    }
  });

  for (const sort of ["newest", "stars"]) {
    it(`pages forward and back through "${sort}" without gaps or repeats`, async () => {
      const all = (await listPublicPrompts(query(`sort=${sort}`), 100)).prompts.map((p) => p.id);

      const forward: string[] = [];
      let page = await listPublicPrompts(query(`sort=${sort}`), 3);
      forward.push(...page.prompts.map((p) => p.id));
      while (page.nextCursor) {
        page = await listPublicPrompts(withCursor(sort, page.nextCursor), 3);
        forward.push(...page.prompts.map((p) => p.id));
      }
      assert.deepEqual(forward, all);

      // `page` is now the last page: walk back to the first.
      const backward = page.prompts.map((p) => p.id);
      while (page.prevCursor) {
        page = await listPublicPrompts(withCursor(sort, page.prevCursor), 3);
        backward.unshift(...page.prompts.map((p) => p.id));
      }
      assert.deepEqual(backward, all);
    });
  }

  it("filters by hub, type, tool and price", async () => {
    const hub = await listPublicPrompts(query("hub=students"));
    assert.equal(hub.total, 2);
    assert.ok(hub.prompts.every((p) => p.hub?.slug === "students"));
    const workflows = await listPublicPrompts(query("type=workflow"));
    assert.deepEqual(workflows.prompts.map((p) => p.type), ["workflow"]);
    assert.equal((await listPublicPrompts(query("tool=cursor"))).total, 1);
    // Searches with a query are covered by search.test.ts.
    const cheap = await listPublicPrompts(query("max_price=1"));
    assert.ok(cheap.total > 0);
    assert.ok(cheap.prompts.every((p) => p.access === "free"));
  });

  it("offers filter options that published prompts use", async () => {
    const options = await listFilterOptions();
    assert.ok(options.aiTools.some((tool) => tool.slug === "chatgpt"));
    assert.ok(options.languages.includes("en"));
  });
});
