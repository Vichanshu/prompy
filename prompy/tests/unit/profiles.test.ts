import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { checkHandle, isHandleShaped, nextHandleChangeAt, normalizeHandle } from "@/lib/profiles/handle";
import {
  avatarView,
  cloudinaryAvatarUrl,
  generatedAvatarSrc,
  isValidSeed,
  sniffImage,
} from "@/lib/profiles/avatar";
import { canOpenTab, parseKind, parseTab, tabsFor } from "@/lib/profiles/tabs";
import { decodeCollectionCursor, encodeCollectionCursor, pageFromRows } from "@/lib/profiles/cursor";
import { collectionHref, creatorHref } from "@/lib/profiles/links";
import { avatarSeedChoices, renderVoxelAvatar } from "@/lib/server/voxel-avatar";

const reason = (value: unknown, official = false) => {
  const result = checkHandle(value, { official });
  return result.ok ? null : result.reason;
};

describe("usernames", () => {
  it("normalises case, spaces and a leading @", () => {
    assert.equal(normalizeHandle("  @Maya_Makes "), "maya_makes");
    assert.equal(normalizeHandle(42), null);
    assert.deepEqual(checkHandle("@Maya_Makes"), { ok: true, handle: "maya_makes" });
  });

  it("refuses bad shapes and non-strings", () => {
    for (const bad of ["ab", "a".repeat(31), "_maya", "maya_", "maya-makes", "maya makes", "mäya", "", null, 7, {}]) {
      assert.ok(reason(bad), `expected ${JSON.stringify(bad)} to be refused`);
    }
  });

  it("refuses reserved names and prompy look-alikes for everyone but official accounts", () => {
    for (const reserved of ["admin", "API", "settings", "root", "creators", "official"]) {
      assert.match(reason(reserved) ?? "", /reserved/);
    }
    assert.ok(reason("prompy_team"));
    assert.ok(reason("realprompy"));
    assert.equal(reason("prompy_team", true), null);
  });

  it("checks URL shape cheaply", () => {
    assert.ok(isHandleShaped("Maya_1"));
    assert.ok(!isHandleShaped("maya/../admin"));
    assert.ok(!isHandleShaped("x".repeat(40)));
    assert.ok(!isHandleShaped(undefined));
  });

  it("enforces a 30 day cooldown", () => {
    const now = new Date("2026-12-13T00:00:00Z");
    assert.equal(nextHandleChangeAt(null, now), null);
    assert.equal(nextHandleChangeAt(new Date("2026-11-01T00:00:00Z"), now), null);
    assert.deepEqual(
      nextHandleChangeAt(new Date("2026-12-01T00:00:00Z"), now),
      new Date("2026-12-31T00:00:00Z"),
    );
  });
});

describe("avatars", () => {
  const bytes = (...values: number[]) => new Uint8Array([...values, ...new Array(16).fill(0)]);
  const ascii = (text: string) => new TextEncoder().encode(text);

  it("sniffs PNG, JPEG and WebP by their bytes", () => {
    assert.equal(sniffImage(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)), "png");
    assert.equal(sniffImage(bytes(0xff, 0xd8, 0xff, 0xe0)), "jpeg");
    const webp = ascii("RIFF\u0000\u0000\u0000\u0000WEBPVP8 ");
    assert.equal(sniffImage(webp), "webp");
  });

  it("refuses SVG, GIF, HTML and text renamed as an image", () => {
    assert.equal(sniffImage(ascii('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')), null);
    assert.equal(sniffImage(ascii("GIF89a....")), null);
    assert.equal(sniffImage(ascii("<!doctype html><html>")), null);
    assert.equal(sniffImage(ascii("RIFF0000WAVEfmt ")), null);
    assert.equal(sniffImage(new Uint8Array()), null);
  });

  it("validates seeds", () => {
    assert.ok(isValidSeed("0190a7c2-1111-7abc-8def-0123456789ab"));
    assert.ok(isValidSeed("AbCdEfGh_-12"));
    for (const bad of ["short", "a".repeat(65), "has space here", "../../etc/passwd", "<svg>", 12]) {
      assert.ok(!isValidSeed(bad), String(bad));
    }
  });

  it("builds Cloudinary URLs only from safe parts", () => {
    assert.equal(
      cloudinaryAvatarUrl("demo", "prompy/avatars/user1/AbCdEfGh12", 17),
      "https://res.cloudinary.com/demo/image/upload/c_fill,g_face,w_512,h_512/f_auto/q_auto/v17/prompy/avatars/user1/AbCdEfGh12",
    );
    assert.equal(cloudinaryAvatarUrl("demo", "other/folder/x", 1), null);
    assert.equal(cloudinaryAvatarUrl("de mo", "prompy/avatars/user1/AbCdEfGh12", 1), null);
    assert.equal(cloudinaryAvatarUrl("demo", "prompy/avatars/user1/AbCdEfGh12", 0), null);
  });

  it("falls back to the generated avatar without Cloudinary", () => {
    const profile = { avatarSeed: "AbCdEfGh12", avatarKey: "prompy/avatars/u/AbCdEfGh12", avatarVersion: 3 };
    assert.deepEqual(avatarView(profile, undefined), { kind: "generated", src: "/avatars/voxel/AbCdEfGh12" });
    assert.equal(avatarView(profile, "demo").kind, "uploaded");
    assert.equal(avatarView({ ...profile, avatarKey: null, avatarVersion: null }, "demo").kind, "generated");
  });

  it("renders the same voxel SVG for the same seed and nothing for bad seeds", () => {
    const first = renderVoxelAvatar("AbCdEfGh12");
    assert.ok(first?.startsWith("<svg"));
    assert.equal(renderVoxelAvatar("AbCdEfGh12"), first);
    assert.notEqual(renderVoxelAvatar("ZyXwVuTs98"), first);
    assert.ok(!/<script|\son\w+=/i.test(first ?? ""));
    assert.equal(renderVoxelAvatar("<script>"), null);
    assert.equal(generatedAvatarSrc("AbCdEfGh12"), "/avatars/voxel/AbCdEfGh12");
  });

  it("offers six distinct valid seeds", () => {
    const seeds = avatarSeedChoices();
    assert.equal(seeds.length, 6);
    assert.equal(new Set(seeds).size, 6);
    assert.ok(seeds.every(isValidSeed));
  });
});

describe("collection tabs", () => {
  it("parses kinds and tabs strictly", () => {
    assert.equal(parseKind("skills"), "skills");
    assert.equal(parseKind("plugins"), null);
    assert.equal(parseTab(undefined), "public");
    assert.equal(parseTab("starred"), "starred");
    assert.equal(parseTab(["private"]), null);
    assert.equal(parseTab("everything"), null);
  });

  it("shows owner-only tabs to the owner only", () => {
    for (const tab of ["private", "purchased", "starred"] as const) {
      assert.equal(canOpenTab(tab, false), false);
      assert.equal(canOpenTab(tab, true), true);
    }
    assert.ok(canOpenTab("public", false));
    assert.deepEqual(tabsFor(false), ["public"]);
    assert.deepEqual(tabsFor(true), ["public", "private", "purchased", "starred"]);
  });

  it("builds links", () => {
    assert.equal(creatorHref("Maya"), "/creator/maya");
    assert.equal(collectionHref("maya", "skills"), "/creator/maya/skills");
    assert.equal(collectionHref("maya", "skills", { tab: "starred", cursor: "abc" }), "/creator/maya/skills?tab=starred&cursor=abc");
  });
});

describe("collection cursors", () => {
  const id = "0190a7c2-1111-7abc-8def-0123456789ab";
  const at = new Date("2026-12-13T10:00:00.000Z");

  it("round-trips and stays tied to its tab", () => {
    const value = encodeCollectionCursor({ tab: "private", direction: "after", at, id });
    assert.deepEqual(decodeCollectionCursor(value, "private"), { tab: "private", direction: "after", at, id });
    assert.equal(decodeCollectionCursor(value, "public"), null);
  });

  it("starts over for dates the database cannot hold", () => {
    const raw = (date: string) => Buffer.from(JSON.stringify([0, "a", date, id])).toString("base64url");
    assert.equal(decodeCollectionCursor(raw("-010000-01-01T00:00:00.000Z"), "public"), null);
    assert.equal(decodeCollectionCursor(raw("+275760-09-13T00:00:00.000Z"), "public"), null);
    assert.ok(decodeCollectionCursor(raw("1970-01-01T00:00:00.000Z"), "public"));
  });

  it("refuses junk", () => {
    for (const junk of ["", "!!!", "a".repeat(300), 5, ["x"], Buffer.from("[0,\"a\",\"bad\",\"x\"]").toString("base64url")]) {
      assert.equal(decodeCollectionCursor(junk, "public"), null);
    }
  });

  it("pages forward and back", () => {
    const rows = Array.from({ length: 4 }, (_, i) => ({ at: new Date(at.getTime() - i * 1000), id }));
    const first = pageFromRows(rows, 3, null, "public", (row) => row);
    assert.equal(first.items.length, 3);
    assert.ok(first.next);
    assert.equal(first.prev, null);
    const second = pageFromRows(rows.slice(3), 3, decodeCollectionCursor(first.next, "public"), "public", (row) => row);
    assert.equal(second.next, null);
    assert.ok(second.prev);
    // Going back: rows arrive oldest first and are flipped for display.
    const back = pageFromRows([...rows.slice(0, 3)].reverse(), 3, decodeCollectionCursor(second.prev, "public"), "public", (row) => row);
    assert.deepEqual(back.items, rows.slice(0, 3));
    assert.equal(back.prev, null);
    assert.ok(back.next);
  });
});
