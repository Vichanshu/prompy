import assert from "node:assert/strict";
import { describe, it } from "node:test";

// The main app's own helpers: the admin copies must give identical answers.
import * as app from "../../../prompy/lib/drafts/text";
import { checkSource, MIN_BODY_CHARS, parseCsv, readRecords, summarise, titleFromBody, toCandidates, type RawRecord } from "@/lib/curation/import";
import {
  cardSchema, CURATION_ERRORS, curationErrorKey, isAllowedLicense, LICENSES, nextAfter, noticeForAction, publishSchema, reopenSchema,
} from "@/lib/curation/rules";
import { buildTags, MAX_TAGS, normaliseTag, normaliseTags, readTags, slugify, splitTagInput } from "@/lib/curation/tags";

const UUID = "0198a1b2-c3d4-7e5f-8a9b-0123456789ab";
const now = new Date().toISOString();

describe("tags", () => {
  it("gives the same names and slugs as the main app's editor", () => {
    const samples = ["Marketing", "  #Cold   Email ", "Café au lait", "हिन्दी", "C++ tips", "ChatGPT 4o", "a_b-c", "!!!", "  "];
    for (const sample of samples) {
      assert.deepEqual(normaliseTag(sample), app.normaliseTag(sample), `normaliseTag(${JSON.stringify(sample)})`);
      assert.equal(slugify(sample), app.slugify(sample), `slugify(${JSON.stringify(sample)})`);
    }
    assert.deepEqual(normaliseTags(samples), app.normaliseTags(samples));
  });

  it("splits typed tags on commas, semicolons and lines", () => {
    assert.deepEqual(splitTagInput("a, b;c\n d ,, "), ["a", "b", "c", "d"]);
  });

  const all = [{ name: "Email", slug: "email" }, { name: "Sales", slug: "sales" }];

  it("keeps ticked tags, drops unticked ones and adds new ones in order", () => {
    const built = buildTags({ all, keepSlugs: ["sales"], picked: "Marketing", typed: "Cold outreach, sales" });
    assert.deepEqual("tags" in built && built.tags.map((tag) => tag.name), ["Sales", "Marketing", "Cold outreach"]);
  });

  it("refuses a name whose address would be longer than the database allows", () => {
    const long = "ﬃ".repeat(27);
    assert.ok(normaliseTag(long)!.slug.length > 80);
    assert.deepEqual(buildTags({ all: [], keepSlugs: [], picked: "", typed: long }), { error: "tag_slug_length" });
  });

  it("can remove every tag", () => {
    const built = buildTags({ all, keepSlugs: [], picked: "", typed: "" });
    assert.deepEqual("tags" in built && built.tags, []);
  });

  it("refuses more than eight tags and names over 40 characters", () => {
    const many = Array.from({ length: MAX_TAGS + 1 }, (_, i) => `tag${i}`).join(",");
    assert.deepEqual(buildTags({ all: [], keepSlugs: [], picked: "", typed: many }), { error: "tag_limit" });
    assert.deepEqual(buildTags({ all: [], keepSlugs: [], picked: "", typed: "x".repeat(41) }), { error: "tag_name_length" });
  });

  it("only believes well-formed stored tags", () => {
    assert.deepEqual(readTags([{ name: "A", slug: "a" }, { name: 1 }, null, "x"]), [{ name: "A", slug: "a" }]);
    assert.deepEqual(readTags("nope"), []);
  });
});

describe("licences", () => {
  it("allows only the open licences that permit commercial reuse", () => {
    for (const id of Object.keys(LICENSES)) assert.ok(isAllowedLicense(id));
    for (const id of ["gpl-3.0", "agpl-3.0", "cc-by-sa-4.0", "cc-by-nc-4.0", "cc-by-nd-4.0", "unknown", "", "proto", "toString"]) assert.ok(!isAllowedLicense(id), id);
  });

  it("refuses a bad source before reading any row", () => {
    assert.match(checkSource({ name: "x", license: "cc-by-nc-4.0" }) ?? "", /not allowed/);
    assert.match(checkSource({ name: "", license: "mit" }) ?? "", /source name/);
    assert.match(checkSource({ name: "x", license: "mit", url: "http://example.com" }) ?? "", /https/);
    assert.equal(checkSource({ name: "prompts.chat", license: "cc0-1.0", url: "https://github.com/f/prompts.chat" }), null);
  });
});

describe("the card form", () => {
  const good = { itemId: UUID, expected: now, action: "accepted", title: " A title ", body: "Write a poem about {topic}.", language: "en" };

  it("accepts a minimal card and trims the title", () => {
    const parsed = cardSchema.parse(good);
    assert.equal(parsed.title, "A title");
    assert.deepEqual(parsed.keepTag, []);
    assert.equal(parsed.view, "pending");
  });

  it("accepts a language the importer kept that the menu does not list", () => {
    assert.equal(cardSchema.parse({ ...good, language: "it" }).language, "it");
    assert.equal(cardSchema.parse({ ...good, language: "pt-BR" }).language, "pt-BR");
  });

  it("turns one ticked chip into a list and keeps several", () => {
    assert.deepEqual(cardSchema.parse({ ...good, keepTag: "email" }).keepTag, ["email"]);
    assert.deepEqual(cardSchema.parse({ ...good, keepTag: ["email", "sales"] }).keepTag, ["email", "sales"]);
  });

  it("refuses unknown fields, a made-up decision, a bad hub id or language, and over-long text", () => {
    assert.ok(!cardSchema.safeParse({ ...good, extra: "x" }).success);
    assert.ok(!cardSchema.safeParse({ ...good, action: "published" }).success);
    assert.ok(!cardSchema.safeParse({ ...good, hubId: "not-a-uuid" }).success);
    assert.ok(!cardSchema.safeParse({ ...good, language: "English" }).success);
    assert.ok(!cardSchema.safeParse({ ...good, language: "EN" }).success);
    assert.ok(!cardSchema.safeParse({ ...good, about: "a".repeat(301) }).success);
    assert.ok(!cardSchema.safeParse({ ...good, title: "   " }).success);
    assert.ok(!cardSchema.safeParse({ ...good, body: "" }).success);
  });

  it("needs the confirmation to publish, and a limit in range", () => {
    assert.ok(!publishSchema.safeParse({ ownerId: "u1" }).success);
    assert.ok(publishSchema.safeParse({ ownerId: "u1", confirm: "yes" }).success);
    assert.ok(!publishSchema.safeParse({ ownerId: "u1", confirm: "yes", limit: 500 }).success);
    assert.ok(!reopenSchema.safeParse({ itemId: "x", expected: now }).success);
  });

  it("goes to the next card after a decision and stays after a save", () => {
    assert.equal(nextAfter("accepted", UUID, "pending"), "/curation");
    assert.equal(nextAfter("rejected", UUID, "second_look"), "/curation?view=second_look");
    assert.equal(nextAfter("save", UUID, "pending"), `/curation?item=${UUID}`);
    assert.equal(nextAfter("save", UUID, "second_look"), `/curation?item=${UUID}&view=second_look`, "saving keeps the list");
    assert.equal(nextAfter("accepted", UUID, "pending", "prompts.chat"), "/curation?source=prompts.chat", "a decision keeps the source filter");
    assert.equal(noticeForAction("save"), "saved");
    assert.equal(noticeForAction("second_look"), "second_look");
  });
});

describe("database errors", () => {
  it("maps the named errors to fixed keys and leaves others alone", () => {
    assert.equal(curationErrorKey(new Error("prompy_curation_stale")), "curation_stale");
    assert.equal(curationErrorKey(new Error("ERROR: prompy_curation_incomplete: choose an active hub")), "curation_incomplete");
    assert.equal(curationErrorKey(new Error("prompy_curation_not_admin")), "curation_not_admin");
    assert.equal(curationErrorKey(new Error("something else")), null);
    for (const key of Object.keys(CURATION_ERRORS)) assert.ok(CURATION_ERRORS[key as keyof typeof CURATION_ERRORS].length > 10);
  });
});

describe("the import file reader", () => {
  it("reads quoted CSV with commas, doubled quotes and line breaks", () => {
    const rows = parseCsv('act,prompt\r\n"Ada, the guide","Say ""hi""\nthen stop"\r\nB,plain\r\n');
    assert.deepEqual(rows, [["act", "prompt"], ["Ada, the guide", 'Say "hi"\nthen stop'], ["B", "plain"]]);
  });

  it("reads JSON as an array or an object with a list", () => {
    assert.deepEqual(readRecords('[{"prompt":"a","n":1}]', "json"), [{ prompt: "a", n: "1" }]);
    assert.deepEqual(readRecords('{"items":[{"prompt":["x","y"]}]}', "json"), [{ prompt: "x, y" }]);
    assert.throws(() => readRecords('{"nope":1}', "json"), /array/);
  });

  const body = (text: string) => `${text} `.repeat(Math.ceil(MIN_BODY_CHARS / (text.length + 1)) + 1).trim();

  it("keeps real prompts and says why it skipped the rest", () => {
    const records: RawRecord[] = [
      { act: "Guide", prompt: "I want you to act as a travel guide for {city}. Suggest three places and one tip each.", tags: "Travel, #Planning" },
      { act: "", prompt: "short" },
      { act: "", prompt: "" },
      { act: "", prompt: "!!!! ???? ;;;; 1234 5678 !!!! ???? ;;;; 1234 5678 !!!! ???? ;;;;" },
      { act: "Copy", prompt: "I want you to act as a travel guide for {city}.   Suggest three places and one tip each." },
      { act: "", prompt: "x".repeat(20_001) },
    ];
    const { candidates, skipped } = toCandidates(records, { body: "prompt", title: "act", tags: "tags" });
    assert.equal(candidates.length, 1);
    assert.equal(candidates[0]!.title, "Guide");
    assert.deepEqual(candidates[0]!.tags.map((tag) => tag.slug), ["travel", "planning"]);
    assert.deepEqual(skipped.map((item) => item.reason), ["too_short", "no_text", "mostly_symbols", "repeated_in_file", "too_long"]);
    assert.ok(summarise(records.length, candidates.length, skipped).join("\n").includes("skipped 1: too short"));
  });

  it("drops a tag with a too-long address instead of failing the whole import", () => {
    const { candidates } = toCandidates([{ p: "Summarise this article for a busy reader in three bullets", t: `${"ﬃ".repeat(27)}, fine` }], { body: "p", tags: "t" });
    assert.deepEqual(candidates[0]!.tags.map((tag) => tag.slug), ["fine"]);
  });

  it("makes a title from the first line when the source has none, and keeps input and output apart", () => {
    assert.equal(titleFromBody("\n## Write a launch email\nmore"), "Write a launch email");
    assert.equal(titleFromBody("   "), "Untitled prompt");
    const { candidates } = toCandidates([{ p: body("Summarise this article for a busy reader"), i: "Some article", o: "Three bullets" }], { body: "p", input: "i", output: "o" });
    assert.equal(candidates[0]!.exampleInput, "Some article");
    assert.equal(candidates[0]!.exampleOutput, "Three bullets");
    assert.equal(candidates[0]!.language, "en");
  });
});

describe("what the screen may read as the admin role", () => {
  it("only reads views and tables the role is granted", async () => {
    const { readFileSync } = await import("node:fs");
    const code = readFileSync(new URL("../../lib/server/curation.ts", import.meta.url), "utf8");
    // The role reads these views and these two public taxonomy tables (docs/admin-database.md), and nothing else.
    const allowed = new Set(["admin_curation_item", "admin_curation_counts", "admin_curation_publisher", "admin_tag_usage", "hub"]);
    const used = [...code.matchAll(/\b(?:FROM|JOIN)\s+"([a-z_]+)"/g)].map((match) => match[1]!);
    assert.ok(used.length >= 5, "found the queries");
    for (const name of used) assert.ok(allowed.has(name), `${name} is not readable by the admin role`);
  });
});
