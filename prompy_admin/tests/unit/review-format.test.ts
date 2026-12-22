import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parsePreview } from "@/lib/review/markdown";
import { hostOf, isOutputKind, looksLikeCode, resolveOutputKind, safeHttpsUrl, splitPlaceholders, stripCodeFence } from "@/lib/review/output";
// The member app's own parser (it imports nothing). It must give the same blocks as the admin copy.
import { parsePreview as memberParsePreview } from "../../../prompy/lib/discovery/output-preview";

const MARKDOWN_SAMPLES = [
  "# Title\n\nSome **bold** and `code` text.\nSecond line.",
  "- one\n- two\n  \n1. first\n2. second",
  "[ ] open task\n[x] done task\n- [ ] bullet task\n- [x] bullet done",
  "| a | b |\n| --- | --- |\n| 1 | 2 |\n| **3** | `4` |",
  "```js\nconst a = 1;\n```\n\nafter",
  "```\nnever closed",
  "<script>alert(1)</script> ![x](https://e.com/a.png) [link](https://e.com)",
  "",
  "###### deep heading #####",
  "plain\n\n\n\nparagraphs   with   spaces",
];

const KIND_SAMPLES = [
  { kind: "code", hubSlug: null, output: "x", visitUrl: null, imageUrl: null },
  { kind: "nope", hubSlug: "coding", output: "x", visitUrl: "https://a.dev", imageUrl: null },
  { kind: null, hubSlug: "coding", output: "x", visitUrl: "https://a.dev", imageUrl: null },
  { kind: null, hubSlug: "writing", output: "x", visitUrl: "https://a.dev", imageUrl: null },
  { kind: null, hubSlug: null, output: "  ", visitUrl: null, imageUrl: "https://a.dev/i.png" },
  { kind: null, hubSlug: null, output: "const a = 1", visitUrl: null, imageUrl: null },
  { kind: null, hubSlug: null, output: "```ts\nlet a\n```", visitUrl: null, imageUrl: null },
  { kind: null, hubSlug: null, output: "Just words.", visitUrl: null, imageUrl: null },
];

describe("review formatting matches the member app", () => {
  it("parses Markdown into the same blocks", () => {
    for (const sample of MARKDOWN_SAMPLES) assert.deepEqual(parsePreview(sample), memberParsePreview(sample), JSON.stringify(sample));
  });
});

describe("output kind", () => {
  it("says whether the creator chose it", () => {
    assert.deepEqual(resolveOutputKind({ kind: "image", hubSlug: null, output: "", visitUrl: null, imageUrl: null }), { kind: "image", chosen: true });
    assert.deepEqual(resolveOutputKind({ kind: null, hubSlug: null, output: "hello", visitUrl: null, imageUrl: null }), { kind: "text", chosen: false });
  });
  it("knows the four kinds and nothing else", () => {
    for (const kind of ["text", "code", "image", "website"]) assert.equal(isOutputKind(kind), true);
    for (const kind of ["video", "", null, 3]) assert.equal(isOutputKind(kind), false);
  });
  it("spots code and shows the host of a link", () => {
    assert.equal(looksLikeCode("import x from 'y'"), true);
    assert.equal(looksLikeCode("Hello there"), false);
    assert.equal(hostOf("https://www.example.com/a"), "example.com");
  });
});

describe("placeholders", () => {
  it("marks {names} in order and keeps every character", () => {
    const parts = splitPlaceholders("Hi {name}, about {topic}. { x } {1bad}");
    assert.deepEqual(parts.filter((p) => p.placeholder).map((p) => p.text), ["{name}", "{topic}"]);
    assert.equal(parts.map((p) => p.text).join(""), "Hi {name}, about {topic}. { x } {1bad}");
    assert.deepEqual(splitPlaceholders(""), []);
  });
});

describe("rendering is never HTML", () => {
  it("keeps tags, links and images as literal text", () => {
    const blocks = parsePreview('<img src=x onerror="alert(1)"> [a](javascript:alert(1)) <script>x</script> ![i](https://e.com/a.png)');
    assert.equal(blocks.length, 1);
    assert.equal(blocks[0]!.type, "paragraph");
    assert.equal(JSON.stringify(blocks).includes('"type":"link"'), false);
  });
});

describe("output rules (same answers as the public page)", () => {
  it("lets the creator's choice win, then falls back the same way", () => {
    const base = { hubSlug: null, output: "x", visitUrl: null, imageUrl: null };
    assert.equal(resolveOutputKind({ ...base, kind: "code" }).kind, "code");
    assert.equal(resolveOutputKind({ ...base, kind: "nope", hubSlug: "coding", visitUrl: "https://a.dev" }).kind, "website");
    assert.equal(resolveOutputKind({ ...base, kind: null, hubSlug: "coding", visitUrl: "https://a.dev" }).kind, "website");
    assert.equal(resolveOutputKind({ ...base, kind: null, hubSlug: "writing", visitUrl: "https://a.dev" }).kind, "text");
    assert.equal(resolveOutputKind({ ...base, kind: null, output: "  ", imageUrl: "https://a.dev/i.png" }).kind, "image");
    assert.equal(resolveOutputKind({ ...base, kind: null, output: "const a = 1" }).kind, "code");
    assert.equal(resolveOutputKind({ ...base, kind: null, output: "```ts\nlet a\n```" }).kind, "code");
    assert.equal(resolveOutputKind({ ...base, kind: null, output: "Just words." }).kind, "text");
  });
  it("only ever links to plain https addresses", () => {
    assert.equal(safeHttpsUrl("https://a.dev/x?y=1"), "https://a.dev/x?y=1");
    assert.equal(safeHttpsUrl("  https://a.dev  "), "https://a.dev/");
    for (const bad of ["http://a.dev", "javascript:alert(1)", "data:text/html,x", "https://u:p@a.dev", "/relative", "", null, undefined]) {
      assert.equal(safeHttpsUrl(bad), null, String(bad));
    }
  });
  it("removes one surrounding code fence and nothing else", () => {
    assert.equal(stripCodeFence("```js\nx\n```"), "x");
    assert.equal(stripCodeFence("````js\nx\n````"), "x");
    assert.equal(stripCodeFence("````md\n```js\nx\n```\n````"), "```js\nx\n```");
    assert.equal(stripCodeFence("```\ny\n```"), "y");
    assert.equal(stripCodeFence("no fence"), "no fence");
    assert.equal(stripCodeFence("```open"), "```open");
  });
});

describe("stripCodeFence on hostile input", () => {
  it("returns quickly and unchanged for fence text built to stall a backtracking pattern", () => {
    const text = "`".repeat(1600) + "js\nx\n" + "`".repeat(1600) + "!";
    const started = Date.now();
    assert.equal(stripCodeFence(text), text);
    assert.ok(Date.now() - started < 100, "took too long");
  });
});

describe("code fences in the Markdown parser", () => {
  it("closes only on a fence at least as long as the opening one", () => {
    const blocks = parsePreview("````md\n```js\nx\n```\n````\nafter");
    assert.deepEqual(blocks[0], { type: "code", text: "```js\nx\n```" });
    assert.equal(blocks.length, 2);
  });
  it("still closes an ordinary fence and survives one that never closes", () => {
    assert.deepEqual(parsePreview("```\na\n```")[0], { type: "code", text: "a" });
    assert.deepEqual(parsePreview("```\na\nb")[0], { type: "code", text: "a\nb" });
  });
});
