import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  addTag,
  browseHref,
  decodeCursor,
  encodeCursor,
  MAX_QUERY_LENGTH,
  parseBrowseParams,
  removeTag,
  type BrowseCursor,
} from "@/lib/discovery/query";

const id = "0193b6a0-1c2d-7e3f-8a9b-0c1d2e3f4a5b";
const token = (value: unknown) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");

describe("cursor encoding", () => {
  it("round-trips newest and star cursors in both directions", () => {
    const cursors: BrowseCursor[] = [
      { sort: "newest", direction: "after", key: "2026-12-10T09:05:00.000Z", id },
      { sort: "newest", direction: "before", key: "2026-12-10T09:05:00.000Z", id },
      { sort: "stars", direction: "after", key: 42, id },
      { sort: "stars", direction: "before", key: 0, id },
    ];
    for (const cursor of cursors) {
      const encoded = encodeCursor(cursor);
      assert.match(encoded, /^[A-Za-z0-9_-]+$/);
      assert.deepEqual(decodeCursor(encoded), cursor);
    }
  });

  const rejected: [string, string | undefined][] = [
    ["missing", undefined],
    ["not base64", "!!!"],
    ["not JSON", Buffer.from("hello").toString("base64url")],
    ["wrong shape", token({ a: 1 })],
    ["bad sort", token(["x", "a", 1, id])],
    ["bad id", token(["s", "a", 1, "1; drop table"])],
    ["negative stars", token(["s", "a", -1, id])],
    ["fractional stars", token(["s", "a", 1.5, id])],
    ["bad date", token(["n", "a", "yesterday", id])],
    ["star key on newest", token(["n", "a", 3, id])],
    ["too long", "a".repeat(201)],
  ];
  for (const [label, value] of rejected) {
    it(`rejects a ${label} cursor`, () => assert.equal(decodeCursor(value), null));
  }
});

describe("parseBrowseParams", () => {
  it("keeps valid filters and the sort", () => {
    const query = parseBrowseParams({
      q: "  exam notes ",
      hub: "students",
      type: "skill",
      access: "paid",
      tag: "active-recall",
      tool: "chatgpt",
      language: "en",
      sort: "stars",
    });
    assert.deepEqual(query, {
      filters: {
        q: "exam notes",
        hub: "students",
        type: "skill",
        access: "paid",
        tags: ["active-recall"],
        tool: "chatgpt",
        language: "en",
      },
      sort: "stars",
      cursor: null,
      searchCursor: null,
    });
  });

  it("drops unknown or malformed values instead of failing", () => {
    const query = parseBrowseParams(
      new URLSearchParams(
        "hub=Not A Slug&type=video&access=gratis&sort=random&language=12&tag=a--b",
      ),
    );
    assert.deepEqual(query, { filters: {}, sort: "newest", cursor: null, searchCursor: null });
  });

  it("ignores repeated parameters and caps the search length", () => {
    const query = parseBrowseParams({ hub: ["a", "b"], q: "x".repeat(500) });
    assert.equal(query.filters.hub, undefined);
    assert.equal(query.filters.q?.length, MAX_QUERY_LENGTH);
  });

  it("combines up to three distinct, valid tags in the order given", () => {
    const query = parseBrowseParams(
      new URLSearchParams("tag=notes&tag=Bad Tag&tag=notes&tag=u-1a2b3c4d&tag=exam&tag=extra"),
    );
    assert.deepEqual(query.filters.tags, ["notes", "u-1a2b3c4d", "exam"]);
    assert.deepEqual(parseBrowseParams({ tag: ["a", "b"] }).filters.tags, ["a", "b"]);
    assert.equal(parseBrowseParams({ tag: "" }).filters.tags, undefined);
  });

  it("only looks at the first few repeated tags", () => {
    const params = new URLSearchParams();
    for (let i = 0; i < 5000; i++) params.append("tag", "Not Valid");
    params.append("tag", "late");
    assert.equal(parseBrowseParams(params).filters.tags, undefined);
  });

  it("ignores tags longer than a slug may be", () => {
    assert.equal(parseBrowseParams({ tag: "a".repeat(81) }).filters.tags, undefined);
    assert.deepEqual(parseBrowseParams({ tag: "a".repeat(80) }).filters.tags, ["a".repeat(80)]);
  });

  it("discards a cursor made for a different sort", () => {
    const encoded = encodeCursor({ sort: "stars", direction: "after", key: 3, id });
    assert.equal(parseBrowseParams({ cursor: encoded }).cursor, null);
    assert.notEqual(parseBrowseParams({ cursor: encoded, sort: "stars" }).cursor, null);
  });
});

describe("browseHref", () => {
  it("keeps filters, leaves out the default sort and empty values", () => {
    const query = { filters: { hub: "work", q: "notes" }, sort: "relevance" as const };
    assert.equal(browseHref("/explore", query), "/explore?hub=work&q=notes");
    assert.equal(
      browseHref("/explore", query, { hub: undefined, cursor: "abc" }),
      "/explore?q=notes&cursor=abc",
    );
    assert.equal(browseHref("/explore", { filters: {}, sort: "stars" }), "/explore?sort=stars");
    assert.equal(browseHref("/explore", { filters: {}, sort: "newest" }), "/explore");
  });

  it("writes tags as repeated values and can replace them", () => {
    const query = { filters: { tags: ["notes", "exam"], q: "x" }, sort: "stars" as const };
    assert.equal(browseHref("/explore", query), "/explore?q=x&tag=notes&tag=exam&sort=stars");
    assert.equal(
      browseHref("/explore", query, { tags: removeTag(query.filters, "notes"), cursor: "c" }),
      "/explore?q=x&tag=exam&sort=stars&cursor=c",
    );
    assert.deepEqual(addTag({ tags: ["a", "b", "c"] }, "d"), ["a", "b", "c"]);
    assert.deepEqual(addTag({ tags: ["a"] }, "a"), ["a"]);
    assert.deepEqual(addTag({}, "a"), ["a"]);
  });

  it("round-trips through parseBrowseParams", () => {
    const query = parseBrowseParams(new URLSearchParams("tag=b&tag=a&hub=work&sort=stars"));
    const href = browseHref("/explore", query);
    assert.deepEqual(parseBrowseParams(new URL(href, "https://x.test").searchParams), query);
  });
});

describe("search parameters", () => {
  it("sorts a search by best match unless another sort is chosen", () => {
    assert.equal(parseBrowseParams({ q: "notes" }).sort, "relevance");
    assert.equal(parseBrowseParams({ q: "notes", sort: "stars" }).sort, "stars");
    // Best match needs a query.
    assert.equal(parseBrowseParams({ sort: "relevance" }).sort, "newest");
  });

  it("writes the sort only when it is not the default for the result", () => {
    const search = { filters: { q: "notes" }, sort: "newest" as const };
    assert.equal(browseHref("/explore", search), "/explore?q=notes&sort=newest");
    assert.equal(browseHref("/explore", { ...search, sort: "relevance" }), "/explore?q=notes");
    // Removing the query drops best match with it.
    assert.equal(
      browseHref("/explore", { filters: { q: "notes" }, sort: "relevance" }, { q: undefined }),
      "/explore",
    );
  });

  it("reads max_price as whole rupees within range", () => {
    assert.equal(parseBrowseParams({ max_price: "499" }).filters.maxPrice, 499);
    for (const bad of ["0", "-5", "4.5", "1e3", "100001", "abc", "9999999"]) {
      assert.equal(parseBrowseParams({ max_price: bad }).filters.maxPrice, undefined, bad);
    }
    const href = browseHref("/explore", { filters: { maxPrice: 250 }, sort: "newest" });
    assert.equal(href, "/explore?max_price=250");
    assert.equal(parseBrowseParams(new URL(href, "https://x.test").searchParams).filters.maxPrice, 250);
  });

  it("cleans the query text", () => {
    const query = parseBrowseParams({ q: "  write\u0000  a\u200b   cover   letter " });
    assert.equal(query.filters.q, "write a cover letter");
    const long = Array.from({ length: 30 }, (_, i) => `w${i}`).join(" ");
    assert.equal(parseBrowseParams({ q: long }).filters.q?.split(" ").length, 16);
  });

  it("keeps search page tokens apart from listing cursors", () => {
    const listing = encodeCursor({ sort: "newest", direction: "after", key: "2026-12-10T09:05:00.000Z", id });
    const search = parseBrowseParams({ q: "notes", cursor: listing });
    assert.equal(search.cursor, null);
    assert.equal(search.searchCursor, null);
    const token = parseBrowseParams({ q: "notes", cursor: "s1.h.24.0a1b2c3d" });
    assert.deepEqual(token.searchCursor, { mode: "hybrid", offset: 24, fingerprint: "0a1b2c3d" });
    assert.equal(parseBrowseParams({ cursor: "s1.h.24.0a1b2c3d" }).cursor, null);
  });
});
