import assert from "node:assert/strict";
import { it } from "node:test";
import { draftExample } from "@/lib/drafts/example";
import { EMPTY_DRAFT } from "@/lib/drafts/types";
import { cardOutputImage } from "@/lib/discovery/output-image";

it("previews a captioned screenshot using the same image as the published card", () => {
  const fields = { ...EMPTY_DRAFT, exampleImageUrl: "https://images.example/output.webp", exampleOutput: "Source-provided screenshot" };
  const example = draftExample(fields, "coding")!;
  assert.equal(example.kind, "text");
  assert.equal(example.output, fields.exampleOutput);
  assert.equal(example.imageUrl, cardOutputImage("prompt-id", example.imageUrl));
  assert.equal(example.modelName, null);
  assert.equal(example.generatedOn, null);
});

it("previews a linked website or a chosen image format without inventing a model", () => {
  const fields = { ...EMPTY_DRAFT, exampleUrl: "https://example.com/", exampleImageUrl: "https://images.example/a.webp" };
  assert.equal(draftExample(fields, "coding")?.kind, "website");
  assert.equal(draftExample({ ...fields, exampleKind: "image" }, "coding")?.kind, "image");
});

it("never renders unsafe unsaved links or images, and keeps the empty state", () => {
  assert.equal(draftExample({ ...EMPTY_DRAFT, exampleImageUrl: "data:image/png,abc", exampleUrl: "javascript:alert(1)" }, null), null);
  const example = draftExample({ ...EMPTY_DRAFT, exampleOutput: "Caption", exampleImageUrl: "https://u:p@example.com/a.webp" }, null)!;
  assert.equal(example.imageUrl, null);
  assert.equal(example.kind, "text");
});

it("strips code fences exactly as the public code renderer does", () => {
  const fields = { ...EMPTY_DRAFT, exampleOutput: "```js\nconst answer = 42;\n```" };
  assert.equal(draftExample(fields, null)?.output, "const answer = 42;");
  assert.equal(draftExample({ ...fields, exampleKind: "text" }, null)?.output, fields.exampleOutput);
});
