import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { messageFor } from "@/lib/review/decision";
import { STAFF_ERRORS } from "@/lib/server/auth/staff-admin";
import {
  HUB_IMAGES, hubCreateSchema, hubDeleteSchema, hubUpdateSchema, parseTagFilters, resolveHubSlug, tagDeleteSchema, tagQuery, tagRenameSchema,
  TAXONOMY_ERRORS, taxonomyErrorKey,
} from "@/lib/taxonomy/rules";
import { checkTagRename, hubSlugFromName, normaliseTag, slugify } from "@/lib/taxonomy/slug";
// The main app's own file: the admin copy must agree with it.
import * as app from "../../../prompy/lib/drafts/text.ts";

const SAMPLES = [
  "JavaScript", "javascript", "  Java  Script ", "#AI tools", "Café au lait", "naïve résumé", "C++", "C#", "node.js", "Hello, World!", "a--b", "-lead-", "ÅÄÖ",
  "हिन्दी", "日本語", "😀", "", "   ", "x".repeat(100), "Prompt Engineering 101", "ﬁne", "Ａｂｃ", "tag/with/slashes", "snake_case_name",
];

describe("slug rules copied from the main app", () => {
  it("make the same slug and the same tag on many inputs", () => {
    for (const sample of SAMPLES) {
      assert.equal(slugify(sample), app.slugify(sample), `slugify ${JSON.stringify(sample)}`);
      assert.deepEqual(normaliseTag(sample), app.normaliseTag(sample), `normaliseTag ${JSON.stringify(sample)}`);
    }
  });
});

describe("renaming a tag keeps its web address", () => {
  it("allows capital letters, spacing and accents", () => {
    assert.deepEqual(checkTagRename("javascript", "JavaScript"), { ok: true, name: "JavaScript" });
    assert.deepEqual(checkTagRename("javascript", "  JAVASCRIPT "), { ok: true, name: "JAVASCRIPT" });
    assert.deepEqual(checkTagRename("cafe-au-lait", "Café au  lait"), { ok: true, name: "Café au lait" });
  });
  it("refuses a different word or a different address", () => {
    assert.deepEqual(checkTagRename("javascript", "TypeScript"), { ok: false, error: "tag_slug_changes" });
    assert.deepEqual(checkTagRename("java-script", "JavaScript"), { ok: false, error: "tag_slug_changes" });
  });
  it("lets a no-Latin-letters tag change only its letter case", () => {
    const slug = normaliseTag("हिन्दी")!.slug;
    assert.match(slug, /^u-[0-9a-f]{8}$/);
    assert.deepEqual(checkTagRename(slug, "हिन्दी"), { ok: true, name: "हिन्दी" });
    assert.deepEqual(checkTagRename(slug, "हिन्दी भाषा"), { ok: false, error: "tag_slug_changes" });
    const latin = normaliseTag("Σίγμα")!.slug;
    assert.equal(checkTagRename(latin, "ΣΊΓΜΑ").ok, normaliseTag("ΣΊΓΜΑ")!.slug === latin);
  });
  it("refuses empty and over-long names", () => {
    assert.deepEqual(checkTagRename("a", "   "), { ok: false, error: "tag_name_length" });
    assert.deepEqual(checkTagRename("a", "#"), { ok: false, error: "tag_name_length" });
    assert.deepEqual(checkTagRename("a".repeat(41), "a".repeat(41)), { ok: false, error: "tag_name_length" });
  });
});

describe("a new hub's web address", () => {
  it("is typed, or made from the name, and must be a valid slug", () => {
    assert.deepEqual(resolveHubSlug("", hubSlugFromName("Study Skills")), { slug: "study-skills" });
    assert.deepEqual(resolveHubSlug(" custom-one ", "ignored"), { slug: "custom-one" });
    assert.deepEqual(resolveHubSlug("", hubSlugFromName("हिन्दी")), { error: "hub_slug_bad" });
    assert.deepEqual(resolveHubSlug("Bad Slug", "x"), { error: "hub_slug_bad" });
    assert.deepEqual(resolveHubSlug("a--b", "x"), { error: "hub_slug_bad" });
    assert.deepEqual(resolveHubSlug("a".repeat(61), "x"), { error: "hub_slug_bad" });
  });
});

describe("form schemas", () => {
  const id = "0197f1a0-0000-7000-8000-000000000001";
  const expected = "2026-12-16T10:00:00.000Z";
  const hub = { name: "Writing", description: "Words", imageKey: "categories.webp", sortOrder: "10", active: "true" };
  it("hub create trims, bounds and allows only the listed pictures", () => {
    assert.ok(hubCreateSchema.safeParse(hub).success);
    assert.equal(hubCreateSchema.safeParse({ ...hub, name: "  " }).success, false);
    assert.equal(hubCreateSchema.safeParse({ ...hub, name: "x".repeat(61) }).success, false);
    assert.equal(hubCreateSchema.safeParse({ ...hub, description: "x".repeat(301) }).success, false);
    assert.equal(hubCreateSchema.safeParse({ ...hub, sortOrder: "10000" }).success, false);
    assert.equal(hubCreateSchema.safeParse({ ...hub, sortOrder: "-1" }).success, false);
    assert.equal(hubCreateSchema.safeParse({ ...hub, sortOrder: "1.5" }).success, false);
    assert.equal(hubCreateSchema.safeParse({ ...hub, imageKey: "../secret.png" }).success, false);
    assert.equal(hubCreateSchema.safeParse({ ...hub, imageKey: "https://evil.example/a.png" }).success, false);
    assert.equal(hubCreateSchema.safeParse({ ...hub, imageKey: "" }).success, true);
    for (const image of HUB_IMAGES) assert.ok(hubCreateSchema.safeParse({ ...hub, imageKey: image }).success);
    assert.equal(hubCreateSchema.safeParse({ ...hub, active: "maybe" }).success, false);
    assert.equal(hubCreateSchema.safeParse({ ...hub, extra: "x" }).success, false, "strict");
  });
  it("hub update and delete need a real id and the loaded time", () => {
    assert.ok(hubUpdateSchema.safeParse({ ...hub, id, expected }).success);
    assert.equal(hubUpdateSchema.safeParse({ ...hub, id: "nope", expected }).success, false);
    assert.equal(hubUpdateSchema.safeParse({ ...hub, id, expected: "yesterday" }).success, false);
    assert.equal(hubUpdateSchema.safeParse({ ...hub, id, expected, slug: "changed" }).success, false, "no slug on an edit");
    assert.ok(hubDeleteSchema.safeParse({ id, expected, confirm: "yes" }).success);
    assert.equal(hubDeleteSchema.safeParse({ id, expected }).success, false);
  });
  it("tag rename and delete carry the loaded name; delete needs the confirmation", () => {
    assert.ok(tagRenameSchema.safeParse({ id, name: "JavaScript", expected: "Javascript" }).success);
    assert.equal(tagRenameSchema.safeParse({ id, name: "JavaScript" }).success, false);
    assert.equal(tagRenameSchema.safeParse({ id, name: "JavaScript", expected: "x", kind: "ai_tool" }).success, false, "kind cannot be sent");
    assert.ok(tagDeleteSchema.safeParse({ id, expected: "Javascript", confirm: "yes" }).success);
    assert.equal(tagDeleteSchema.safeParse({ id, expected: "Javascript" }).success, false);
  });
});

describe("database errors become plain keys", () => {
  const key = (message: string) => taxonomyErrorKey(new Error(message));
  it("maps each rule the database enforces", () => {
    assert.equal(key("prompy_taxonomy_changed"), "taxonomy_changed");
    assert.equal(key('duplicate key value violates unique constraint "hub_name_lower_key"'), "hub_name_taken");
    assert.equal(key('duplicate key value violates unique constraint "hub_slug_key"'), "hub_slug_taken");
    assert.equal(key('new row for relation "hub" violates check constraint "hub_name_length"'), "hub_name_length");
    assert.equal(key('violates check constraint "hub_description_length"'), "hub_description_length");
    assert.equal(key('violates check constraint "hub_sort_order_range"'), "hub_sort_order_range");
    assert.equal(key('violates check constraint "hub_image_key_format"'), "hub_image_bad");
    assert.equal(key('violates foreign key constraint "prompt_revision_hub_id_fkey"'), "hub_in_use");
    assert.equal(key('violates foreign key constraint "revision_tag_tag_id_fkey"'), "tag_in_use");
    assert.equal(key("tag.slug cannot change (a -> b)"), "slug_fixed");
    assert.equal(key("something unrelated"), null);
  });
  it("every key has a fixed message, and messages are found by own key only", () => {
    for (const k of Object.keys(TAXONOMY_ERRORS)) assert.ok(STAFF_ERRORS[k as keyof typeof STAFF_ERRORS], k);
    assert.ok(!messageFor("__proto__", STAFF_ERRORS));
    assert.equal(messageFor("tag_in_use", STAFF_ERRORS), TAXONOMY_ERRORS.tag_in_use);
  });
});

describe("the tag list's query string", () => {
  it("reads filters, ignores junk, and round-trips", () => {
    const filters = parseTagFilters({ q: " java ", kind: "ai_tool", unused: "yes", afterName: "Java", afterId: "0197f1a0-0000-7000-8000-000000000001" });
    assert.deepEqual(filters, { q: "java", kind: "ai_tool", unused: true, after: { name: "Java", id: "0197f1a0-0000-7000-8000-000000000001" } });
    assert.deepEqual(parseTagFilters({ q: "j", kind: "bogus", afterName: "x", afterId: "not-an-id" }), { q: null, kind: null, unused: false, after: null });
    assert.equal(tagQuery({ q: "java", kind: null, unused: false }), "?q=java");
    assert.equal(tagQuery({ q: null, kind: null, unused: false }), "");
  });
});
