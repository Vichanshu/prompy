import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { preloadImage } from "@/lib/profiles/preload-image";

type Outcome = "load" | "error" | "never";

/** Stands in for the browser's Image, which Node does not have. */
function stubImage(outcome: Outcome) {
  class FakeImage {
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    set src(_value: string) {
      if (outcome === "load") queueMicrotask(() => this.onload?.());
      if (outcome === "error") queueMicrotask(() => this.onerror?.());
    }
  }
  Object.assign(globalThis, { Image: FakeImage });
}

describe("preloadImage", () => {
  afterEach(() => Reflect.deleteProperty(globalThis, "Image"));

  it("says whether the picture loaded", async () => {
    stubImage("load");
    assert.equal(await preloadImage("/photo"), true);
    stubImage("error");
    assert.equal(await preloadImage("/photo"), false);
  });

  it("gives up after the timeout instead of hanging", async () => {
    stubImage("never");
    assert.equal(await preloadImage("/photo", 5), false);
  });
});
