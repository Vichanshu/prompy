import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  canReadPromptText,
  canViewListing,
  isPubliclyListed,
  keepsBuyerAccess,
  type ListingState,
} from "@/lib/prompt-detail/access";
import { formatPrice } from "@/lib/config";
import { resolveOutputKind, safeHttpsUrl, siteInfo, stripCodeFence } from "@/lib/prompt-detail/output";
import {
  listingSelect,
  revisionSelect,
  toPromptDetail,
  type ListingRow,
  type RevisionRow,
} from "@/lib/prompt-detail/serialize";

const SECRET = "SECRET-PROMPT-BODY-7f3a";
const VARIANT_SECRET = "SECRET-VARIANT-BODY-91c2";

/** Every key in a (nested) Prisma select object. */
function selectKeys(select: object): string[] {
  return Object.entries(select).flatMap(([key, value]) =>
    value && typeof value === "object" ? [key, ...selectKeys(value)] : [key],
  );
}

const published: ListingState = {
  ownerId: "owner",
  visibility: "public",
  status: "published",
  publishedRevisionId: "rev",
  publishedAt: new Date("2026-12-10T09:00:00Z"),
  isSeed: false,
  owner: { banned: false, banExpires: null },
};

const listing = (access: "free" | "paid"): ListingRow => ({
  id: "0193b6a0-1c2d-7e3f-8a9b-0c1d2e3f4a5b",
  slug: "landing-page-builder",
  ownerId: "owner",
  type: "prompt",
  visibility: "public",
  status: "published",
  access,
  priceMinor: access === "paid" ? 49900 : null,
  currency: access === "paid" ? "INR" : null,
  publishedRevisionId: "rev",
  publishedAt: new Date("2026-12-10T09:00:00Z"),
  starCount: 4,
  isSeed: false,
  archivedByStaff: false,
  owner: { name: "Account", banned: false, banExpires: null, profile: { handle: "maya", displayName: "Maya Shah", isOfficial: false, avatarSeed: "MayaSeed01", avatarKey: null, avatarVersion: null } },
});

const revision: RevisionRow = {
  id: "rev",
  version: 2,
  title: "Build a landing page",
  summary: "One prompt, a full page.",
  language: "en",
  intendedUse: "Marketing sites",
  requirements: "",
  usageInstructions: "Paste and fill in",
  limitations: "",
  attribution: null,
  lockedPreview: "Generates a complete landing page.",
  bestModel: "Claude Sonnet",
  hub: { slug: "coding", name: "Coding & technology", isActive: true },
  tags: [
    { tag: { slug: "web", name: "web", kind: "topic" } },
    { tag: { slug: "claude", name: "Claude", kind: "ai_tool" } },
  ],
  variants: [{ id: "var-gpt", modelName: "GPT-5", position: 0, isRecommended: false }],
  examples: [
    {
      id: "ex-main",
      variantId: null,
      sampleInputLabel: "Brief",
      sampleInput: "A bakery in Pune",
      output: "Landing page with hero, menu and contact form.",
      outputKind: null,
      outputImageUrl: "https://images.example.com/shot.png",
      outputUrl: "https://bakery.example.com/",
      modelName: "Claude Sonnet",
      generatedOn: new Date("2026-12-01T00:00:00Z"),
    },
  ],
};

const bodies = { main: SECRET, variants: new Map([["var-gpt", VARIANT_SECRET]]) };

describe("prompt detail access rules", () => {
  it("lists only public, published prompts, and samples only when allowed", () => {
    assert.equal(isPubliclyListed(published, false), true);
    assert.equal(isPubliclyListed({ ...published, isSeed: true }, false), false);
    assert.equal(isPubliclyListed({ ...published, isSeed: true }, true), true);
    assert.equal(isPubliclyListed({ ...published, visibility: "private", status: "draft" }, true), false);
    assert.equal(isPubliclyListed({ ...published, publishedRevisionId: null }, true), false);
  });

  it("unlists a banned creator's prompts until the ban ends", () => {
    const now = new Date("2026-12-14T12:00:00Z");
    const banned = (banExpires: Date | null) => ({ ...published, owner: { banned: true, banExpires } });
    assert.equal(isPubliclyListed(banned(null), true, now), false);
    assert.equal(isPubliclyListed(banned(new Date("2026-12-15T00:00:00Z")), true, now), false);
    // An expired ban no longer counts; a deleted owner is not banned.
    assert.equal(isPubliclyListed(banned(new Date("2026-12-13T00:00:00Z")), true, now), true);
    assert.equal(isPubliclyListed({ ...published, owner: { banned: null, banExpires: null } }, true, now), true);
    assert.equal(isPubliclyListed({ ...published, owner: null }, true, now), true);
    // The banned owner still sees their own listing.
    assert.equal(canViewListing(banned(null), "owner", true), true);
    assert.equal(canViewListing(banned(null), "someone-else", true), false);
  });

  it("shows private and draft prompts to their owner only", () => {
    const draft = { ...published, visibility: "private" as const, status: "draft" as const };
    assert.equal(canViewListing(draft, "owner", true), true);
    assert.equal(canViewListing(draft, "someone-else", true), false);
    assert.equal(canViewListing(draft, null, true), false);
    assert.equal(canViewListing({ ...draft, ownerId: null }, null, true), false);
  });

  it("unlocks paid text only for the owner or an active entitlement", () => {
    const paid = { access: "paid" as const, ownerId: "owner" };
    assert.equal(canReadPromptText({ ...paid, viewerId: "owner", hasActiveEntitlement: false }), true);
    assert.equal(canReadPromptText({ ...paid, viewerId: "buyer", hasActiveEntitlement: true }), true);
    assert.equal(canReadPromptText({ ...paid, viewerId: "visitor", hasActiveEntitlement: false }), false);
    assert.equal(canReadPromptText({ ...paid, viewerId: null, hasActiveEntitlement: true }), false);
    // A visitor without an account gets a preview of a free prompt, never the whole text.
    assert.equal(
      canReadPromptText({ access: "free", ownerId: "owner", viewerId: null, hasActiveEntitlement: false }),
      false,
    );
    assert.equal(canReadPromptText({ access: "free", ownerId: "owner", viewerId: "visitor", hasActiveEntitlement: false }), true);
  });
});

describe("prompt detail serializer", () => {
  it("never selects prompt bodies in the metadata queries", () => {
    const keys = [...selectKeys(listingSelect), ...selectKeys(revisionSelect)];
    for (const forbidden of ["body", "contentHash", "email", "placeholders"]) {
      assert.ok(!keys.includes(forbidden), `${forbidden} must not be selected`);
    }
  });

  it("drops every body for a locked prompt, even when one is passed", () => {
    const detail = toPromptDetail(
      listing("paid"),
      revision,
      { isOwner: false, entitled: false, unlocked: false },
      bodies,
    );
    const json = JSON.stringify(detail);
    assert.ok(!json.includes(SECRET));
    assert.ok(!json.includes(VARIANT_SECRET));
    assert.equal(detail.locked, true);
    assert.ok(detail.versions.every((version) => version.locked && !("text" in version)));
    assert.equal(detail.lockedPreview, "Generates a complete landing page.");
    assert.equal(detail.priceMinor, 49900);
  });

  it("returns every model version's text when unlocked, recommended first", () => {
    const detail = toPromptDetail(
      listing("paid"),
      revision,
      { isOwner: true, entitled: false, unlocked: true },
      bodies,
    );
    assert.deepEqual(
      detail.versions.map((version) => [version.modelName, version.locked ? null : version.text]),
      [
        ["Claude Sonnet", SECRET],
        ["GPT-5", VARIANT_SECRET],
      ],
    );
    assert.equal(detail.bestModel, "Claude Sonnet");
    assert.equal(detail.versions[0]!.recommended, true);
  });

  it("puts a recommended variant first and marks the best model from it", () => {
    const detail = toPromptDetail(
      listing("free"),
      { ...revision, variants: [{ ...revision.variants[0]!, isRecommended: true }] },
      { isOwner: false, entitled: false, unlocked: true },
      bodies,
    );
    assert.equal(detail.versions[0]!.key, "var-gpt");
    assert.equal(detail.bestModel, "GPT-5");
    assert.equal(detail.versions[1]!.recommended, false);
    assert.equal(detail.priceMinor, null);
  });

  it("falls back to the main examples for a variant without its own", () => {
    const detail = toPromptDetail(
      listing("free"),
      revision,
      { isOwner: false, entitled: false, unlocked: true },
      bodies,
    );
    const gpt = detail.versions.find((version) => version.key === "var-gpt")!;
    assert.equal(gpt.examplesFromMain, true);
    assert.equal(gpt.examples[0]!.id, "ex-main");
  });

  it("does not link a hidden hub, but still uses it to pick the output kind", () => {
    const detail = toPromptDetail(
      listing("free"),
      { ...revision, hub: { ...revision.hub!, isActive: false } },
      { isOwner: false, entitled: false, unlocked: true },
      bodies,
    );
    assert.equal(detail.hub, null);
    assert.equal(detail.versions[0]!.examples[0]!.kind, "website");
  });

  it("shows a website output with a visit link and site info", () => {
    const detail = toPromptDetail(
      listing("free"),
      revision,
      { isOwner: false, entitled: false, unlocked: true },
      bodies,
    );
    const example = detail.versions[0]!.examples[0]!;
    assert.equal(example.kind, "website");
    assert.equal(example.visitUrl, "https://bakery.example.com/");
    assert.deepEqual(example.site, {
      host: "bakery.example.com",
      iconUrl: "https://bakery.example.com/favicon.ico",
    });
    assert.equal(example.generatedOn, "2026-12-01");
    assert.deepEqual(detail.aiTools, [{ slug: "claude", name: "Claude" }]);
    assert.deepEqual(detail.tags, [{ slug: "web", name: "web" }]);
    assert.deepEqual(detail.hub, { slug: "coding", name: "Coding & technology" });
  });

  it("has no visit link when the stored link is unsafe", () => {
    const detail = toPromptDetail(
      listing("free"),
      {
        ...revision,
        examples: [
          { ...revision.examples[0]!, outputUrl: "javascript:alert(1)", outputImageUrl: "http://x.test/a.png" },
        ],
      },
      { isOwner: false, entitled: false, unlocked: true },
      bodies,
    );
    const example = detail.versions[0]!.examples[0]!;
    assert.equal(example.visitUrl, null);
    assert.equal(example.imageUrl, null);
    assert.equal(example.kind, "text");
  });
});

describe("output rules", () => {
  it("accepts only https links without credentials", () => {
    assert.equal(safeHttpsUrl("https://example.com/a?b=1"), "https://example.com/a?b=1");
    assert.equal(safeHttpsUrl(" https://example.com "), "https://example.com/");
    for (const bad of ["http://example.com", "javascript:alert(1)", "data:text/html,x", "/relative", "https://u:p@example.com", "", null]) {
      assert.equal(safeHttpsUrl(bad), null, String(bad));
    }
  });

  it("prefers the creator's chosen kind", () => {
    const base = { hubSlug: "coding", output: "", visitUrl: "https://a.test/", imageUrl: null };
    assert.equal(resolveOutputKind({ ...base, kind: "image" }), "image");
    assert.equal(resolveOutputKind({ ...base, kind: "bogus" }), "website");
  });

  it("infers a kind from the hub, links and text", () => {
    const base = { kind: null, hubSlug: "writing", visitUrl: null, imageUrl: null };
    assert.equal(resolveOutputKind({ ...base, output: "A friendly email." }), "text");
    assert.equal(resolveOutputKind({ ...base, output: "```ts\nconst a = 1;\n```" }), "code");
    assert.equal(resolveOutputKind({ ...base, output: " ", imageUrl: "https://i.test/a.png" }), "image");
    assert.equal(resolveOutputKind({ ...base, output: "Site", visitUrl: "https://a.test/" }), "text");
    assert.equal(
      resolveOutputKind({ ...base, hubSlug: "coding", output: "Site", visitUrl: "https://a.test/" }),
      "website",
    );
  });

  it("strips a surrounding code fence and reads site hosts", () => {
    assert.equal(stripCodeFence("```html\n<p>Hi</p>\n```"), "<p>Hi</p>");
    assert.equal(stripCodeFence("plain"), "plain");
    assert.equal(siteInfo("https://www.example.com/page")!.host, "example.com");
    assert.equal(siteInfo(null), null);
  });
});

describe("price display", () => {
  it("keeps paise and drops decimals for whole amounts", () => {
    assert.equal(formatPrice(1999, "INR"), "₹19.99");
    assert.equal(formatPrice(2000, "INR"), "₹20");
    assert.equal(formatPrice(49900, "INR"), "₹499");
  });
});

describe("keepsBuyerAccess", () => {
  const archived = { ...published, status: "archived" as const, access: "paid" as const };
  it("keeps buyers on a paid prompt its owner unlisted", () => {
    assert.equal(keepsBuyerAccess(archived), true);
    assert.equal(keepsBuyerAccess({ ...archived, visibility: "private" }), true);
    // Still hidden from everyone else.
    assert.equal(canViewListing(archived, "someone-else", true), false);
  });

  it("does not cover free prompts, staff takedowns or prompts never published", () => {
    assert.equal(keepsBuyerAccess({ ...archived, access: "free" }), false);
    assert.equal(keepsBuyerAccess({ ...archived, archivedByStaff: true }), false);
    assert.equal(keepsBuyerAccess({ ...archived, publishedRevisionId: null, publishedAt: null }), false);
    assert.equal(keepsBuyerAccess({ ...archived, status: "draft" }), false);
  });
});
