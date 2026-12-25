import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  charCount,
  clipChars,
  HUB_REQUEST_MESSAGES,
  HUB_REQUEST_NAME_MAX,
  HUB_REQUEST_REASON_MAX,
  hubNameKey,
  tidyHubName,
  validateHubRequest,
} from "@/lib/hubs/request-validation";

const good = { name: "Cooking", reason: "Recipe planning prompts do not fit any hub." };

describe("hub request validation", () => {
  it("accepts a name and a reason and tidies the spaces", () => {
    const result = validateHubRequest({ name: "  Home   cooking ", reason: `  ${good.reason}  ` });
    assert.deepEqual(result, { ok: true, data: { name: "Home cooking", reason: good.reason } });
  });

  it("refuses anything that is not a plain object with name and reason", () => {
    for (const bad of [null, "x", 5, [], {}, { name: "Cooking" }, { name: 1, reason: good.reason }]) {
      const result = validateHubRequest(bad);
      assert.equal(result.ok, false);
    }
  });

  it("refuses unknown fields, so status or requester can never be sent", () => {
    for (const extra of ["status", "requesterId", "id", "handledBy"]) {
      const result = validateHubRequest({ ...good, [extra]: "open" });
      assert.deepEqual(result, { ok: false, error: HUB_REQUEST_MESSAGES.unknownField });
    }
  });

  it("checks the name length and that it has letters or numbers", () => {
    assert.deepEqual(validateHubRequest({ ...good, name: "a" }), { ok: false, error: HUB_REQUEST_MESSAGES.nameShort });
    assert.deepEqual(validateHubRequest({ ...good, name: "x".repeat(HUB_REQUEST_NAME_MAX + 1) }), { ok: false, error: HUB_REQUEST_MESSAGES.nameLong });
    assert.deepEqual(validateHubRequest({ ...good, name: "!!!" }), { ok: false, error: HUB_REQUEST_MESSAGES.nameSymbols });
    assert.equal(validateHubRequest({ ...good, name: "x".repeat(HUB_REQUEST_NAME_MAX) }).ok, true);
  });

  it("checks the reason length", () => {
    assert.deepEqual(validateHubRequest({ ...good, reason: "too short" }), { ok: false, error: HUB_REQUEST_MESSAGES.reasonShort });
    assert.deepEqual(validateHubRequest({ ...good, reason: "y".repeat(HUB_REQUEST_REASON_MAX + 1) }), { ok: false, error: HUB_REQUEST_MESSAGES.reasonLong });
    assert.equal(validateHubRequest({ ...good, reason: "y".repeat(HUB_REQUEST_REASON_MAX) }).ok, true);
  });

  it("counts characters the way the database does, not UTF-16 units", () => {
    // A letter plus 59 emoji is 119 UTF-16 units but exactly 60 characters.
    assert.equal(validateHubRequest({ ...good, name: `a${"🍳".repeat(59)}` }).ok, true);
    assert.equal(validateHubRequest({ ...good, name: `a${"🍳".repeat(60)}` }).ok, false);
  });

  it("makes one key for names that differ only by case and spacing", () => {
    assert.equal(hubNameKey("  Home   Cooking"), "home cooking");
    assert.equal(hubNameKey("HOME COOKING"), hubNameKey("home cooking"));
    assert.equal(tidyHubName("a \n b\t c"), "a b c");
  });
});

describe("counting characters like the database", () => {
  it("counts code points, not UTF-16 units", () => {
    assert.equal(charCount("abc"), 3);
    assert.equal(charCount("🍳"), 1);
    assert.equal(charCount(`a${"🍳".repeat(59)}`), 60);
  });

  it("clips without splitting an emoji", () => {
    assert.equal(clipChars("abcdef", 3), "abc");
    assert.equal(clipChars("abc", 5), "abc");
    assert.equal(clipChars("🍳🍳🍳", 2), "🍳🍳");
    assert.equal(clipChars(`a${"🍳".repeat(70)}`, 60), `a${"🍳".repeat(59)}`);
  });
});

describe("hub request panel", () => {
  it("is not a <form>, because it sits inside the editor's form and nested forms submit the whole editor", () => {
    const source = readFileSync(new URL("../../components/create/hub-request-panel.tsx", import.meta.url), "utf8");
    assert.equal(/<form[\s>]/.test(source), false);
    assert.equal(/type="submit"/.test(source), false);
  });

  it("does not use the browser's maxLength, which counts UTF-16 units and would block valid names", () => {
    const source = readFileSync(new URL("../../components/create/hub-request-panel.tsx", import.meta.url), "utf8");
    assert.equal(/maxLength/.test(source), false);
  });
});
