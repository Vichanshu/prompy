import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, it } from "node:test";
import {
  canReadPromptText,
  readLevel,
  canViewListing,
  keepsBuyerAccess,
  type ListingState,
} from "@/lib/prompt-detail/access";
import { promptMetadata } from "@/lib/prompt-detail/metadata";
import { PREVIEW_COPY_MESSAGE, previewRepeatsPrompt } from "@/lib/drafts/preview";
import { parseDraft } from "@/lib/drafts/validation";
import { summariseError } from "@/lib/server/log";

type Viewer = "stranger" | "buyer" | "revokedBuyer" | "owner" | "signedOut";
type Outcome = "hidden" | "locked" | "text" | "preview";

const base: ListingState = {
  ownerId: "owner",
  visibility: "public",
  status: "published",
  publishedRevisionId: "rev",
  publishedAt: new Date("2026-12-10T09:00:00Z"),
  isSeed: false,
  archivedByStaff: false,
  owner: { banned: false, banExpires: null },
};

const viewerId = (viewer: Viewer) => (viewer === "signedOut" ? null : viewer);

/** The same order of checks lib/server/prompt-access.ts runs. */
function outcome(listing: ListingState & { access: "free" | "paid" }, viewer: Viewer): Outcome {
  const id = viewerId(viewer);
  const entitled = viewer === "buyer";
  const visible = canViewListing(listing, id, true) || (id !== null && keepsBuyerAccess(listing) && entitled);
  if (!visible) return "hidden";
  const read = readLevel({ access: listing.access, ownerId: listing.ownerId, viewerId: id, hasActiveEntitlement: entitled });
  return read === "full" ? "text" : read === "preview" ? "preview" : "locked";
}

const states = {
  freeListed: { ...base, access: "free" as const },
  paidListed: { ...base, access: "paid" as const },
  paidUnlisted: { ...base, access: "paid" as const, status: "archived" as const },
  paidTakenDown: { ...base, access: "paid" as const, status: "archived" as const, archivedByStaff: true },
  paidBannedCreator: { ...base, access: "paid" as const, owner: { banned: true, banExpires: null } },
  privateDraft: { ...base, access: "paid" as const, visibility: "private" as const, status: "draft" as const, publishedRevisionId: null, publishedAt: null },
  inReview: { ...base, access: "paid" as const, status: "submitted" as const, publishedRevisionId: null, publishedAt: null },
};

/** The access matrix from the issue 14 plan. */
const MATRIX: Record<keyof typeof states, Record<Viewer, Outcome>> = {
  freeListed: { signedOut: "preview", stranger: "text", buyer: "text", revokedBuyer: "text", owner: "text" },
  paidListed: { signedOut: "locked", stranger: "locked", buyer: "text", revokedBuyer: "locked", owner: "text" },
  paidUnlisted: { signedOut: "hidden", stranger: "hidden", buyer: "text", revokedBuyer: "hidden", owner: "text" },
  paidTakenDown: { signedOut: "hidden", stranger: "hidden", buyer: "hidden", revokedBuyer: "hidden", owner: "text" },
  paidBannedCreator: { signedOut: "hidden", stranger: "hidden", buyer: "hidden", revokedBuyer: "hidden", owner: "text" },
  privateDraft: { signedOut: "hidden", stranger: "hidden", buyer: "hidden", revokedBuyer: "hidden", owner: "text" },
  inReview: { signedOut: "hidden", stranger: "hidden", buyer: "hidden", revokedBuyer: "hidden", owner: "text" },
};

describe("paid prompt access matrix", () => {
  for (const [state, row] of Object.entries(MATRIX)) {
    for (const [viewer, expected] of Object.entries(row)) {
      it(`${state} / ${viewer} → ${expected}`, () => {
        assert.equal(outcome(states[state as keyof typeof states], viewer as Viewer), expected);
      });
    }
  }

  it("never unlocks paid text from a client flag, a price or a missing viewer", () => {
    assert.equal(canReadPromptText({ access: "paid", ownerId: "owner", viewerId: null, hasActiveEntitlement: true }), false);
    assert.equal(canReadPromptText({ access: "paid", ownerId: null, viewerId: null, hasActiveEntitlement: false }), false);
  });
});

describe("public preview may not repeat the prompt", () => {
  const body =
    "You are a senior product marketer. Write a launch email for {product} aimed at {audience}, with three subject lines and a short call to action.";

  it("refuses a copy, a partial copy and a copy with changed spacing or case", () => {
    assert.equal(previewRepeatsPrompt(body, body), true);
    assert.equal(previewRepeatsPrompt(`Teaser: ${body.slice(10, 90)} and more.`, body), true);
    assert.equal(previewRepeatsPrompt(body.toUpperCase().replace(/ /g, "   "), body), true);
  });

  it("allows a real teaser and short common phrases", () => {
    assert.equal(previewRepeatsPrompt("Drafts a launch email with subject lines for any product.", body), false);
    assert.equal(previewRepeatsPrompt("You are a senior product marketer.", body), false);
    assert.equal(previewRepeatsPrompt("", body), false);
  });

  it("is enforced by the shared draft validator", () => {
    const result = parseDraft({ title: "Launch email", body, preview: body, access: "paid", price: "199" });
    assert.equal(result.ok, false);
    assert.equal(!result.ok && result.errors.preview, PREVIEW_COPY_MESSAGE);
  });

  it("ignores the hidden preview a free draft keeps", () => {
    assert.equal(parseDraft({ title: "Launch email", body, preview: body, access: "free" }).ok, true);
  });
});

describe("server error logging", () => {
  it("keeps the class, code and target, never the message", () => {
    const error = Object.assign(new Error("Invalid `prisma.promptRevisionBody.upsert()` invocation: body: \"SECRET-TEXT\""), {
      name: "PrismaClientKnownRequestError",
      code: "P2002",
      meta: { target: ["revision_id"] },
    });
    const summary = summariseError(error);
    assert.equal(summary.name, "PrismaClientKnownRequestError");
    assert.equal(summary.code, "P2002");
    assert.equal(summary.target, "revision_id");
    assert.ok(!JSON.stringify(summary).includes("SECRET-TEXT"));
  });

  it("drops a code or target that is not a plain identifier", () => {
    const error = Object.assign(new Error("x"), { code: "has spaces and SECRET", meta: { target: "a b" } });
    const summary = summariseError(error);
    assert.equal(summary.code, undefined);
    assert.equal(summary.target, undefined);
  });
});

describe("prompt page metadata", () => {
  it("uses public fields only and keeps unlisted pages out of indexes", () => {
    const listed = promptMetadata({ title: "Launch email", summary: "Public summary.", slug: "launch-email", type: "prompt", hub: null, viewer: { isOwner: false, entitled: true, canStar: true, starred: false, canReport: true, hasOpenReport: false } });
    assert.deepEqual(listed.title, { absolute: "Launch email · Prompy" });
    assert.equal(listed.description, "Public summary.");
    assert.equal((listed.alternates as { canonical: string }).canonical, "/prompt/launch-email");
    const unlisted = promptMetadata({ title: "Draft", summary: "", slug: "draft", type: "prompt", hub: null, viewer: { isOwner: true, entitled: false, canStar: false, starred: false, canReport: false, hasOpenReport: false } });
    assert.deepEqual(unlisted.robots, { index: false, follow: false });
  });
});

const ROOT = join(import.meta.dirname, "..", "..");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "generated" ? [] : sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

const appFiles = ["app", "lib", "components"].flatMap((dir) => sourceFiles(join(ROOT, dir)));
const rel = (path: string) => relative(ROOT, path).split(sep).join("/");

describe("source rules for prompt text", () => {
  it("reads the body tables only in the access service and the owner's own draft code", () => {
    const allowed = new Set(["lib/server/prompt-access.ts", "lib/server/drafts.ts", "lib/server/publishing.ts"]);
    const readers = appFiles
      .filter((path) => /promptRevisionBody|promptVariantBody|prompt_revision_body|prompt_variant_body/.test(readFileSync(path, "utf8")))
      .map(rel)
      // Comments in these name the tables to say they never read them.
      .filter((path) => !["lib/discovery/listing.ts", "lib/prompt-detail/serialize.ts", "lib/drafts/limits.ts"].includes(path));
    assert.deepEqual(readers.filter((path) => !allowed.has(path)), []);
  });

  it("keeps prompt and checkout pages per request: no static params, revalidation or shared cache", () => {
    const routes = appFiles.filter((path) => /app[\\/](prompt|checkout|api[\\/]prompts)[\\/]/.test(path));
    assert.ok(routes.length >= 3);
    for (const path of routes) {
      const source = readFileSync(path, "utf8");
      assert.doesNotMatch(source, /generateStaticParams|export const revalidate|force-static|["']use cache["']|unstable_cache/, rel(path));
    }
  });

  it("avoids TypeScript-only syntax Node's test loader cannot strip (parameter properties)", () => {
    for (const path of appFiles) {
      assert.doesNotMatch(readFileSync(path, "utf8"), /constructor\([^)]*\b(readonly|private|public|protected)\s/, rel(path));
    }
  });

  it("never sends prompt text to an analytics or logging call", () => {
    for (const path of appFiles) {
      const source = readFileSync(path, "utf8");
      assert.doesNotMatch(source, /console\.\w+\([^)]*\.(body|text)\b/, rel(path));
    }
  });
});
