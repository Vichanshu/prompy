import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  cardSelect,
  cursorWhere,
  filtersWhere,
  listingOrder,
  publicPromptWhere,
  toCard,
  type CardRow,
} from "@/lib/discovery/listing";

/** Every key in a (nested) Prisma select object. */
function selectKeys(select: object): string[] {
  return Object.entries(select).flatMap(([key, value]) =>
    value && typeof value === "object" ? [key, ...selectKeys(value)] : [key],
  );
}

type ExampleRow = NonNullable<CardRow["publishedRevision"]>["examples"][number];

const row: CardRow = {
  id: "0193b6a0-1c2d-7e3f-8a9b-0c1d2e3f4a5b",
  slug: "client-brief-decoder",
  type: "skill",
  access: "paid",
  priceMinor: 60000,
  currency: "INR",
  starCount: 3,
  publishedAt: new Date("2026-12-10T09:00:00Z"),
  isSeed: true,
  owner: {
    name: "Account Name",
    banned: false,
    banExpires: null,
    profile: { handle: "maya", displayName: "Maya Shah", isOfficial: false, avatarSeed: "MayaSeed01", avatarKey: null, avatarVersion: null },
  },
  publishedRevision: {
    title: "Decode a client brief",
    summary: "See what's missing.",
    hub: { slug: "work", name: "Work & productivity", imageKey: "observatory.webp", isActive: true },
    examples: [{ output: "## Summary\n- Missing: budget", outputKind: "text", outputImageUrl: null, outputUrl: null }],
    tags: [
      { tag: { slug: "planning", name: "planning", kind: "topic" } },
      { tag: { slug: "chatgpt", name: "ChatGPT", kind: "ai_tool" } },
      { tag: { slug: "brief", name: "brief", kind: "topic" } },
    ],
  },
};

describe("listing privacy", () => {
  it("never selects prompt text or the revision body", () => {
    const keys = selectKeys(cardSelect);
    for (const forbidden of ["body", "lockedPreview", "placeholders", "contentHash", "email"]) {
      assert.ok(!keys.includes(forbidden), `${forbidden} must not be selected`);
    }
  });

  it("only matches public, published prompts with a published revision", () => {
    const now = new Date("2026-12-14T12:00:00Z");
    assert.deepEqual(publicPromptWhere(true, now), {
      visibility: "public",
      status: "published",
      publishedRevisionId: { not: null },
      publishedAt: { not: null },
      // A banned creator's prompts are unlisted until the ban ends.
      NOT: [{ owner: { is: { banned: true, OR: [{ banExpires: null }, { banExpires: { gt: now } }] } } }],
    });
    assert.equal(publicPromptWhere(false).isSeed, false);
  });

  it("builds cards with no field that could carry prompt text", () => {
    const card = toCard(row);
    assert.deepEqual(Object.keys(card).sort(), [
      "access", "author", "currency", "hub", "id", "isSample", "outputPreview", "priceMinor",
      "slug", "starCount", "summary", "tags", "title", "type",
    ]);
    assert.deepEqual(card.tags, [
      { slug: "brief", name: "brief" },
      { slug: "planning", name: "planning" },
    ]);
    assert.deepEqual(card.author, {
      handle: "maya",
      href: "/creator/maya",
      name: "Maya Shah",
      initials: "MS",
      avatar: { kind: "generated", src: "/avatars/voxel/MayaSeed01" },
      official: false,
    });
    assert.equal(card.hub?.image, "/images/observatory.webp");
    assert.equal(card.isSample, true);
  });

  it("links banned creators nowhere until the ban expires", () => {
    const banned = { ...row, owner: { ...row.owner!, banned: true, banExpires: null } };
    assert.equal(toCard(banned).author.href, null);
    const later = new Date(Date.now() + 86_400_000);
    assert.equal(toCard({ ...row, owner: { ...row.owner!, banned: true, banExpires: later } }).author.href, null);
    const expired = new Date(Date.now() - 86_400_000);
    assert.equal(toCard({ ...row, owner: { ...row.owner!, banned: true, banExpires: expired } }).author.href, "/creator/maya");
  });

  it("shows no hub for a hidden hub, since its page is gone", () => {
    const revision = row.publishedRevision!;
    const hidden = { ...row, publishedRevision: { ...revision, hub: { ...revision.hub!, isActive: false } } };
    assert.equal(toCard(hidden).hub, null);
  });

  it("previews a text example only when the detail page would show it as text", () => {
    const withExample = (example: Partial<ExampleRow>, hub = "work") => {
      const revision = row.publishedRevision!;
      return toCard({
        ...row,
        publishedRevision: {
          ...revision,
          hub: { ...revision.hub!, slug: hub },
          examples: [{ ...revision.examples[0]!, ...example }],
        },
      }).outputPreview;
    };
    // An unset kind is inferred, never assumed to be text.
    assert.equal(withExample({ outputKind: null }), "## Summary\n- Missing: budget");
    assert.equal(withExample({ outputKind: null, output: "```js\nlet a = 1\n```" }), null);
    assert.equal(withExample({ outputKind: null, output: "<html><body>Hi</body></html>" }), null);
    assert.equal(withExample({ outputKind: null, outputUrl: "https://example.com/app" }, "coding"), null);
    assert.equal(withExample({ outputKind: null, output: "", outputImageUrl: "https://example.com/a.png" }), null);
    assert.equal(withExample({ outputKind: "website" }), null);
  });

  it("credits a deleted owner without failing", () => {
    assert.equal(toCard({ ...row, owner: null }).author.name, "Former Prompy creator");
  });
});

describe("keyset pagination", () => {
  it("orders newest and most starred with a stable id tie-break", () => {
    assert.deepEqual(listingOrder("newest"), [{ publishedAt: "desc" }, { id: "asc" }]);
    assert.deepEqual(listingOrder("stars"), [{ starCount: "desc" }, { id: "asc" }]);
    assert.deepEqual(listingOrder("stars", true), [{ starCount: "asc" }, { id: "desc" }]);
  });

  it("selects rows after and before a star cursor", () => {
    const id = row.id;
    assert.deepEqual(cursorWhere({ sort: "stars", direction: "after", key: 5, id }), {
      OR: [{ starCount: { lt: 5 } }, { starCount: 5, id: { gt: id } }],
    });
    assert.deepEqual(cursorWhere({ sort: "stars", direction: "before", key: 5, id }), {
      OR: [{ starCount: { gt: 5 } }, { starCount: 5, id: { lt: id } }],
    });
  });

  it("selects rows after a date cursor", () => {
    const key = "2026-12-10T09:00:00.000Z";
    assert.deepEqual(cursorWhere({ sort: "newest", direction: "after", key, id: row.id }), {
      OR: [
        { publishedAt: { lt: new Date(key) } },
        { publishedAt: new Date(key), id: { gt: row.id } },
      ],
    });
  });
});

describe("filters", () => {
  it("adds nothing without filters", () => {
    assert.deepEqual(filtersWhere({}), []);
  });

  it("requires every chosen tag", () => {
    assert.deepEqual(filtersWhere({ tags: ["notes", "u-1a2b3c4d"] }), [
      {
        publishedRevision: {
          is: {
            AND: [
              { tags: { some: { tag: { slug: "notes" } } } },
              { tags: { some: { tag: { slug: "u-1a2b3c4d" } } } },
            ],
          },
        },
      },
    ]);
  });

  it("limits AI tool filters to ai_tool tags", () => {
    assert.deepEqual(filtersWhere({ tool: "chatgpt" }), [
      {
        publishedRevision: {
          is: { AND: [{ tags: { some: { tag: { slug: "chatgpt", kind: "ai_tool" } } } }] },
        },
      },
    ]);
  });
});
