import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { ROUTES } from "@/lib/analytics/catalog";
import { createVisit, reportsItself, routeFor } from "@/lib/analytics/visit";

type Sent = { name: string } & Record<string, unknown>;
const ID = "00000000-0000-4000-8000-000000000001";

function open() {
  const sent: Sent[] = [];
  let n = 0;
  const visit = createVisit((name, data) => void sent.push({ name, ...data }), () => `search-${++n}`);
  const go = (path: string, over: { query?: string; referrer?: string } = {}, about = {}) =>
    visit.page({ path, query: "", referrer: "", host: "prompy.test", ...over }, about);
  const results = (key: string, over = {}) =>
    visit.results({ key, path: "/explore", firstPage: true, reloaded: false, ...over }, { place: "explore" });
  return { sent, go, results, searches: () => sent.filter((e) => e.name === "search_performed") };
}

describe("page patterns", () => {
  it("turns every address into a pattern from the list", () => {
    const cases: [string, string][] = [
      ["/", "/"], ["/explore", "/explore"], ["/explore/", "/explore"], ["/prompt/my-secret-title", "/prompt/[slug]"],
      ["/creators", "/creators"], ["/creator/ana", "/creator/[handle]"], ["/creator/ana/skills", "/creator/[handle]/[kind]"],
      ["/wallet/topup/123", "/wallet/topup/[topUpId]"], ["/auth/verify-email", "/auth/verify-email"],
      ["/other", "other"], ["/wp-admin", "other"], ["/prompt/a/b/c", "other"], ["/prompt/", "other"], ["/prompt/[slug]", "/prompt/[slug]"],
    ];
    for (const [path, route] of cases) assert.equal(routeFor(path), route, path);
    for (const [path] of cases) assert.ok((ROUTES as readonly string[]).includes(routeFor(path)));
    assert.deepEqual(["/prompt/x", "/hubs/x", "/tags/x", "/hubs", "/nope"].map(reportsItself), [true, true, true, false, false]);
  });
});

describe("pages with a part in the address", () => {
  it("each report themselves, so a missing one is not counted as found", () => {
    const pages = readdirSync("app", { recursive: true, encoding: "utf8" }).filter((file) => file.includes("[") && file.endsWith("page.tsx"));
    assert.ok(pages.length > 5);
    for (const page of pages) assert.match(readFileSync(`app/${page}`, "utf8"), /<TrackView\b/, page);
  });
});

describe("page views", () => {
  it("sends one per navigation and none for a re-render", () => {
    const { sent, go } = open();
    for (const path of ["/", "/", "/explore", "/explore", "/"]) go(path);
    assert.deepEqual(sent.map((e) => [e.route, e.from]), [["/", undefined], ["/explore", "/"], ["/", "/explore"]]);
  });

  it("says where the visitor came from on the first page only", () => {
    const { sent, go } = open();
    const from = { referrer: "https://mail.example/inbox?token=abc", query: "?utm_source=news&utm_campaign=dec" };
    go("/", from);
    go("/explore", from);
    assert.deepEqual([sent[0].referrerHost, sent[0].utmSource, sent[0].utmCampaign], ["mail.example", "news", "dec"]);
    assert.deepEqual([sent[1].referrerHost, sent[1].utmSource], [undefined, undefined]);
    const own = open();
    own.go("/", { referrer: "https://prompy.test/explore?q=x" });
    assert.equal(own.sent[0].referrerHost, null);
  });

  it("reads the wanted page and its campaign out of a sign-in link", () => {
    const { sent, go } = open();
    go("/auth", { query: `?next=${encodeURIComponent("/prompt/my-title?utm_source=x&utm_medium=social&secret=1")}` });
    assert.deepEqual([sent[0].route, sent[0].intended, sent[0].utmSource, sent[0].utmMedium], ["/auth", "/prompt/[slug]", "x", "social"]);
    assert.doesNotMatch(JSON.stringify(sent), /my-title|secret/);
    for (const next of ["//evil.example/explore", "https://evil.example/explore", "explore"]) {
      const bad = open();
      bad.go("/auth", { query: `?next=${encodeURIComponent(next)}` });
      assert.equal(bad.sent[0].intended, undefined, next);
    }
  });

  it("never sends the token of a reset or verify link", () => {
    for (const path of ["/auth/reset-password", "/auth/verify-email"]) {
      const { sent, go } = open();
      go(path, { query: "?token=SECRET&next=/explore?token=SECRET" });
      assert.equal(sent[0].route, path);
      assert.doesNotMatch(JSON.stringify(sent), /SECRET/);
    }
  });

  it("reports a missing page as other", () => {
    const { sent, go } = open();
    go("/prompt/nope", {}, { missing: true });
    assert.equal(sent[0].route, "other");
  });
});

describe("searches", () => {
  it("counts a result set once: not on a re-render, the next page, or coming back", () => {
    const { results, searches, go } = open();
    results("a");
    results("a");
    results("a", { firstPage: false });
    go("/prompt/x");
    results("a");
    results("b");
    results("a");
    assert.deepEqual(searches().map((e) => e.searchId), ["search-1", "search-2"]);
  });

  it("counts nothing for a refresh, but counts the next search", () => {
    const { results, searches } = open();
    results("a", { reloaded: true });
    results("a");
    assert.equal(searches().length, 0);
    results("b");
    assert.equal(searches().length, 1);
  });

  it("forgets the search once the list is unfiltered again", () => {
    const sent: Sent[] = [];
    const visit = createVisit((name, data) => void sent.push({ name, ...data }), () => "s");
    visit.page({ path: "/explore", query: "", referrer: "", host: "prompy.test" });
    visit.results({ key: "a", path: "/explore", firstPage: true, reloaded: false }, {});
    visit.noResults();
    visit.page({ path: "/prompt/x", query: "", referrer: "", host: "prompy.test" }, { promptId: ID });
    assert.equal(sent.at(-1)?.searchId, undefined);
  });

  it("counts nothing, and does not throw, when no id can be made", () => {
    const names: string[] = [];
    const visit = createVisit((name) => void names.push(name), () => { throw new Error("insecure page"); });
    visit.results({ key: "a", path: "/explore", firstPage: true, reloaded: false }, {});
    assert.deepEqual(names, []);
  });

  it("links a prompt to the search only when it was opened from the results", () => {
    const { sent, go, results } = open();
    go("/explore");
    results("a");
    go("/prompt/x", {}, { promptId: ID });
    go("/creator/ana");
    go("/prompt/y", {}, { promptId: ID });
    const prompts = sent.filter((e) => e.route === "/prompt/[slug]");
    assert.deepEqual(prompts.map((e) => [e.searchId, e.from]), [["search-1", "/explore"], [undefined, "/creator/[handle]"]]);
  });
});
