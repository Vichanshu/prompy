import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  detectPlaceholders,
  fillPlaceholders,
  isHashedTagSlug,
  makePromptSlug,
  minorToRupees,
  normaliseForHash,
  normaliseTags,
  rupeesToMinor,
  sameTagName,
  slugify,
} from "@/lib/drafts/text";

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

describe("slugs", () => {
  it("builds database-valid slugs from awkward titles", () => {
    for (const title of ["Turn long notes into a revision map!", "  ", "₹₹₹", "Café — résumé tips", "a".repeat(300)]) {
      const slug = makePromptSlug(title, "ab12cd");
      assert.match(slug, SLUG);
      assert.ok(slug.length <= 80);
      assert.ok(slug.endsWith("-ab12cd"));
    }
    assert.equal(makePromptSlug("Café résumé", "x1"), "cafe-resume-x1");
    assert.equal(makePromptSlug("???", "x1"), "prompt-x1");
  });

  it("slugify drops accents and punctuation", () => {
    assert.equal(slugify("  Active   Recall! "), "active-recall");
  });
});

describe("tags", () => {
  it("trims, removes # and duplicates, keeps order", () => {
    assert.deepEqual(normaliseTags(["  Active  recall ", "#study", "active-recall", "", "  "]), [
      { name: "Active recall", slug: "active-recall" },
      { name: "study", slug: "study" },
    ]);
  });
});

describe("non-Latin tags", () => {
  it("keeps them, with a stable database-valid slug", () => {
    const first = normaliseTags(["गणित"]);
    assert.equal(first.length, 1);
    assert.equal(first[0]!.name, "गणित");
    assert.match(first[0]!.slug, SLUG);
    assert.deepEqual(normaliseTags(["गणित", " गणित "]), first);
    assert.notEqual(normaliseTags(["विज्ञान"])[0]!.slug, first[0]!.slug);
  });
  it("still drops blank tags", () => {
    assert.deepEqual(normaliseTags(["", "  ", "#"]), []);
  });
});

describe("hashed tag slugs", () => {
  it("recognises only the u-<8 hex> form", () => {
    const [hindi] = normaliseTags(["गणित"]);
    assert.ok(isHashedTagSlug(hindi!.slug));
    assert.ok(!isHashedTagSlug("u-notes"));
    assert.ok(!isHashedTagSlug("maths"));
  });

  it("treats names that differ only in case or spacing as the same", () => {
    assert.ok(sameTagName("  Ελληνικά  Λέξεις", "ελληνικά λέξεις"));
    assert.ok(!sameTagName("गणित", "विज्ञान"));
  });
});

describe("placeholders", () => {
  it("finds each {name} once, in order", () => {
    assert.deepEqual(detectPlaceholders("Hi {name}, about {topic}. {name} again {1bad} {ok_1}"), [
      "name",
      "topic",
      "ok_1",
    ]);
    assert.deepEqual(detectPlaceholders("no placeholders { here }"), []);
  });
  it("fills typed values and leaves blank ones visible", () => {
    const body = "Hi {name}, about {topic}. {name} again {1bad} { x }";
    assert.equal(
      fillPlaceholders(body, { name: " Asha ", topic: "   " }),
      "Hi Asha, about {topic}. Asha again {1bad} { x }",
    );
    assert.equal(fillPlaceholders("plain text", { name: "x" }), "plain text");
  });
  it("treats names like {constructor} as ordinary placeholders", () => {
    assert.equal(fillPlaceholders("{constructor} {toString}", {}), "{constructor} {toString}");
    assert.equal(fillPlaceholders("{constructor}", { constructor: "x" }), "x");
  });
});

describe("prices", () => {
  it("converts whole rupees to paise and back", () => {
    assert.equal(rupeesToMinor("499", 100000), 49900);
    assert.equal(minorToRupees(49900), "499");
    assert.equal(minorToRupees(null), "");
  });
  it("rejects zero, decimals, negatives, text and huge values", () => {
    for (const bad of ["0", "4.5", "-3", "abc", "", "100001", "1e3", " "]) {
      assert.equal(rupeesToMinor(bad, 100000), null, bad);
    }
  });
});

describe("content hash input", () => {
  it("ignores case, spacing and line endings", () => {
    assert.equal(normaliseForHash("Hello\r\n  World "), normaliseForHash("hello world"));
  });
});
