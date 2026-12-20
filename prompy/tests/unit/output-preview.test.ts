import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { clipExcerpt, parseInline, parsePreview } from "@/lib/discovery/output-preview";

describe("clipExcerpt", () => {
  it("returns null for empty or missing output", () => {
    assert.equal(clipExcerpt(null), null);
    assert.equal(clipExcerpt("  \n "), null);
  });

  it("keeps short output whole and normalises line endings", () => {
    assert.equal(clipExcerpt("a\r\nb"), "a\nb");
  });

  it("cuts long output at a line boundary within the budget", () => {
    const text = Array.from({ length: 40 }, (_, i) => `line number ${i}`).join("\n");
    const out = clipExcerpt(text, 100)!;
    assert.ok(out.length <= 100);
    assert.ok(text.startsWith(out));
    assert.ok(/line number \d+$/.test(out), "ends on a whole line");
  });

  it("still cuts one very long line", () => {
    assert.equal(clipExcerpt("x".repeat(500), 100)!.length, 100);
  });
});

describe("parseInline", () => {
  it("finds bold and code and leaves links and html as text", () => {
    assert.deepEqual(parseInline("a **b** `c` <b>d</b> [e](http://x)"), [
      { text: "a " },
      { text: "b", bold: true },
      { text: " " },
      { text: "c", code: true },
      { text: " <b>d</b> [e](http://x)" },
    ]);
  });
});

describe("parsePreview", () => {
  it("reads headings, bullets, numbers and checklists", () => {
    const blocks = parsePreview(
      "## Decisions\n- Approved budget\n- Deferred hiring\n\n1. First\n2. Second\n\n[x] Done\n[ ] Todo",
    );
    assert.deepEqual(blocks.map((b) => b.type), ["heading", "list", "list", "list"]);
    const checks = blocks[3];
    assert.ok(checks.type === "list");
    assert.deepEqual(checks.items.map((i) => i.checked), [true, false]);
    const numbered = blocks[2];
    assert.ok(numbered.type === "list" && numbered.ordered);
  });

  it("reads a pipe table with its header", () => {
    const [table] = parsePreview("| Topic | Question |\n| --- | --- |\n| Tax | Who pays? |\n| Elasticity | Why? |");
    assert.ok(table.type === "table");
    assert.equal(table.head.length, 2);
    assert.equal(table.rows.length, 2);
    assert.equal(table.rows[0][1][0].text, "Who pays?");
  });

  it("treats an unfinished code fence as code", () => {
    const [block] = parsePreview("```python\nprint(1)");
    assert.deepEqual(block, { type: "code", text: "print(1)" });
  });

  it("never produces markup: html stays literal text", () => {
    const [p] = parsePreview("<script>alert(1)</script>");
    assert.ok(p.type === "paragraph");
    assert.equal(p.inline[0].text, "<script>alert(1)</script>");
  });

  it("falls back to paragraphs for plain prose and keeps its line breaks", () => {
    const [p] = parsePreview("Hello there\nSecond line");
    assert.ok(p.type === "paragraph");
    assert.equal(p.inline[0].text, "Hello there\nSecond line");
  });

  it("starts a table right after a line of prose, with no blank line", () => {
    const blocks = parsePreview("Compare these:\n| A | B |\n| --- | --- |\n| 1 | 2 |");
    assert.equal(blocks[0].type, "paragraph");
    assert.ok(blocks[1].type === "table");
    assert.equal(blocks[1].rows.length, 1);
  });

  it("parses a long run of spaces after a pipe without slowing down", () => {
    const text = "a|b\n" + " ".repeat(7800) + "x";
    const start = performance.now();
    parsePreview(text);
    assert.ok(performance.now() - start < 50);
  });

  it("recognises dividers with colons and outer pipes only", () => {
    assert.ok(parsePreview("| A | B |\n|:--|--:|\n| 1 | 2 |")[0].type === "table");
    assert.ok(parsePreview("A | B\n-- | --\n1 | 2")[0].type === "table");
    assert.notEqual(parsePreview("A | B\n- | -\n1 | 2")[0].type, "table");
  });
});
