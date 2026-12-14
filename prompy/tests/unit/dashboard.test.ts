import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DASHBOARD_SECTIONS,
  isOwnWorkSection,
  libraryRedirect,
  parseSection,
  sectionHref,
} from "@/lib/dashboard/sections";
import { LIBRARY_SCOPES, scopeOfStage, stageOf, type LibraryStage } from "@/lib/library/types";
import type { PublicationStatus, Visibility } from "@/lib/domain";

describe("dashboard sections", () => {
  it("accepts only exact section names", () => {
    for (const section of DASHBOARD_SECTIONS) assert.equal(parseSection(section), section);
    for (const bad of [undefined, null, "", "Private", "overview", "library", "ready", "../private", ["private"], 1]) {
      assert.equal(parseSection(bad), null, String(bad));
    }
  });

  it("builds links with an encoded cursor and no user in them", () => {
    assert.equal(sectionHref(null), "/dashboard");
    assert.equal(sectionHref("starred"), "/dashboard/starred");
    assert.equal(sectionHref("drafts", "a b&c"), "/dashboard/drafts?cursor=a%20b%26c");
  });

  it("sends old library links to the matching section", () => {
    assert.equal(libraryRedirect(undefined), "/dashboard/private");
    assert.equal(libraryRedirect("ready"), "/dashboard/drafts");
    assert.equal(libraryRedirect("published"), "/dashboard/published");
    assert.equal(libraryRedirect(["published"]), "/dashboard/private");
    assert.equal(libraryRedirect("https://evil.example"), "/dashboard/private");
  });

  it("marks only the owner's own lists as own work", () => {
    assert.deepEqual(DASHBOARD_SECTIONS.filter(isOwnWorkSection), [...LIBRARY_SCOPES]);
  });
});

describe("prompt stages", () => {
  const statuses: PublicationStatus[] = ["draft", "submitted", "changes_requested", "rejected", "published", "archived"];
  const visibilities: Visibility[] = ["private", "public"];

  it("puts every status and visibility in exactly one list", () => {
    const expected: Record<string, LibraryStage> = {
      "draft/private": "private",
      "draft/public": "ready",
      "submitted/public": "in_review",
      "changes_requested/public": "changes_requested",
      "rejected/public": "not_approved",
      "published/public": "published",
      "archived/private": "archived",
    };
    for (const status of statuses) {
      for (const visibility of visibilities) {
        const stage = stageOf(status, visibility);
        const key = `${status}/${visibility}`;
        if (key in expected) assert.equal(stage, expected[key], key);
        assert.ok(LIBRARY_SCOPES.includes(scopeOfStage(stage)), key);
      }
    }
    assert.equal(scopeOfStage("private"), "private");
    assert.equal(scopeOfStage("in_review"), "drafts");
    assert.equal(scopeOfStage("archived"), "published");
  });
});

describe("owner's visitor preview of their profile", () => {
  it("can only take owner powers away", async () => {
    const { profileView, previewHref, collectionHref } = await import("@/lib/profiles/links");
    assert.deepEqual(profileView(true, undefined), { isOwner: true, previewing: false });
    assert.deepEqual(profileView(true, "visitor"), { isOwner: false, previewing: true });
    assert.deepEqual(profileView(true, ["visitor"]), { isOwner: true, previewing: false });
    // A visitor gains nothing from any value.
    for (const view of [undefined, "visitor", "owner", "admin", ["owner"]]) {
      assert.deepEqual(profileView(false, view), { isOwner: false, previewing: false });
    }
    assert.equal(previewHref("Maya"), "/creator/maya?view=visitor");
    assert.equal(collectionHref("maya", "skills", { preview: true }), "/creator/maya/skills?view=visitor");
  });
});
