// Needs a migrated database. Creates throwaway users and prompts and removes
// everything it made when it finishes.
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ quiet: true });
process.env.SHOW_SAMPLE_CONTENT = "false";

const { db } = await import("@/lib/db");
const { starPrompt, unstarPrompt, starredIdsFor, withViewerStars } = await import("@/lib/server/stars");
const { addToWindow, readWindow } = await import("@/lib/server/rate-limit");
const { listOwnStarred } = await import("@/lib/server/dashboard");
const { profileStats } = await import("@/lib/server/public-profiles");
const { listPublicPrompts, listPublicCardsBySlugs } = await import("@/lib/server/discovery");
const { getPromptDetail } = await import("@/lib/server/prompt-detail");
const { keywordCandidates } = await import("@/lib/server/search/legs");
const { parseBrowseParams } = await import("@/lib/discovery/query");
const { STAR_CHANGES_PER_MINUTE } = await import("@/lib/stars/state");

const run = randomBytes(4).toString("hex");
const prefix = `zz-star-${run}`;
const word = `starword${run}`;
const userIds: string[] = [];

/** The HTTP status a call fails with, or 0 when it succeeds. */
const status = (promise: Promise<unknown>) =>
  promise.then(() => 0, (error: { status?: number }) => error.status ?? -1);

async function makeUser(label: string) {
  const id = `${prefix}-${label}`;
  await db.user.create({ data: { id, name: `Star ${label}`, email: `${id}@star-test.invalid`, emailVerified: true } });
  userIds.push(id);
  return id;
}

type PromptOptions = {
  owner: string;
  state?: "published" | "draft" | "private" | "archived";
  seed?: boolean;
  title?: string;
};

async function makePrompt({ owner, state = "published", seed = false, title = `Star test ${word}` }: PromptOptions) {
  const prompt = await db.prompt.create({
    data: { slug: `${prefix}-${randomBytes(4).toString("hex")}`, ownerId: owner, type: "prompt", isSeed: seed },
  });
  const revision = await db.promptRevision.create({
    data: { promptId: prompt.id, version: 1, authorId: owner, title, body: { create: { body: "body" } } },
  });
  if (state === "draft") return prompt.id;
  const now = new Date();
  await db.promptRevision.update({
    where: { id: revision.id },
    data: { state: "approved", submittedAt: now, approvedAt: now },
  });
  await db.prompt.update({
    where: { id: prompt.id },
    data: {
      // A private prompt is never "published" (prompt_private_status).
      visibility: state === "private" ? "private" : "public",
      status: state === "published" ? "published" : "archived",
      publishedRevisionId: revision.id,
      publishedAt: now,
    },
  });
  return prompt.id;
}

const countOf = async (promptId: string) =>
  (await db.prompt.findUniqueOrThrow({ where: { id: promptId }, select: { starCount: true } })).starCount;
const rowsOf = (promptId: string) => db.star.count({ where: { promptId } });
/** Unpublishing archives the listing; publishing again restores it. */
const setListed = (promptId: string, listed: boolean) =>
  db.prompt.update({ where: { id: promptId }, data: { status: listed ? "published" : "archived" } });

let owner = "";
let fan = "";
const fans: string[] = [];
const ids: Record<string, string> = {};

before(async () => {
  owner = await makeUser("owner");
  fan = await makeUser("fan");
  for (let i = 0; i < 20; i += 1) fans.push(await makeUser(`fan${i}`));
  ids.public = await makePrompt({ owner });
  ids.crowd = await makePrompt({ owner });
  ids.storm = await makePrompt({ owner });
  ids.draft = await makePrompt({ owner, state: "draft" });
  ids.private = await makePrompt({ owner, state: "private" });
  ids.archived = await makePrompt({ owner, state: "archived" });
  ids.sample = await makePrompt({ owner, seed: true });
});

beforeEach(async () => {
  // Each test starts with a fresh per-minute allowance.
  await db.apiRateLimit.deleteMany({ where: { key: { startsWith: `stars:${prefix}` } } });
});

after(async () => {
  await db.apiRateLimit.deleteMany({ where: { key: { startsWith: `stars:${prefix}` } } });
  await db.prompt.deleteMany({ where: { slug: { startsWith: prefix } } });
  await db.user.deleteMany({ where: { id: { in: userIds } } });
  await db.$disconnect();
});

describe("starring against the database", () => {
  it("stars and unstars, and repeating either is a no-op", async () => {
    assert.deepEqual(await starPrompt(fan, ids.public), { starred: true, starCount: 1 });
    assert.deepEqual(await starPrompt(fan, ids.public), { starred: true, starCount: 1 });
    assert.equal(await rowsOf(ids.public), 1);
    assert.deepEqual(await unstarPrompt(fan, ids.public), { starred: false, starCount: 0 });
    assert.deepEqual(await unstarPrompt(fan, ids.public), { starred: false, starCount: 0 });
    assert.equal(await countOf(ids.public), 0);
  });

  it("lets creators star their own prompts", async () => {
    assert.deepEqual(await starPrompt(owner, ids.public), { starred: true, starCount: 1 });
    await unstarPrompt(owner, ids.public);
  });

  it("keeps one star per person when the same person stars in parallel", async () => {
    await Promise.all(Array.from({ length: 20 }, () => starPrompt(fan, ids.crowd)));
    assert.equal(await rowsOf(ids.crowd), 1);
    assert.equal(await countOf(ids.crowd), 1);
    await unstarPrompt(fan, ids.crowd);
  });

  it("counts exactly when many people star at once", async () => {
    await Promise.all(fans.map((id) => starPrompt(id, ids.crowd)));
    assert.equal(await countOf(ids.crowd), 20);
    await Promise.all(fans.map((id) => unstarPrompt(id, ids.crowd)));
    assert.equal(await countOf(ids.crowd), 0);
  });

  it("keeps the count equal to the star rows through a random star and unstar storm", async () => {
    const calls = Array.from({ length: 120 }, (_, i) => {
      const user = fans[i % fans.length];
      return Math.random() < 0.6 ? starPrompt(user, ids.storm) : unstarPrompt(user, ids.storm);
    });
    await Promise.all(calls);
    assert.equal(await countOf(ids.storm), await rowsOf(ids.storm));
  });

  it("refuses drafts, private, archived and hidden sample prompts with the same 404 as an unknown id", async () => {
    for (const key of ["draft", "private", "archived", "sample"]) {
      assert.equal(await status(starPrompt(fan, ids[key])), 404, key);
    }
    assert.equal(await status(starPrompt(fan, randomUUID())), 404);
    assert.equal(await status(starPrompt(fan, "not-a-uuid")), 404);
    const messages = await Promise.all(
      [ids.private, randomUUID()].map((id) => starPrompt(fan, id).catch((error: Error) => error.message)),
    );
    assert.equal(messages[0], messages[1]);
    // Unstar answers the same whether or not the prompt or a star exists.
    assert.deepEqual(await unstarPrompt(fan, ids.private), await unstarPrompt(fan, randomUUID()));
  });

  it("is refused by the database too, even when the app check is skipped", async () => {
    for (const key of ["draft", "private", "archived"]) {
      await assert.rejects(db.star.create({ data: { userId: fan, promptId: ids[key] } }), /prompy_star_not_allowed/, key);
    }
    // Samples are a per-deployment app rule; the database allows them.
    await db.star.create({ data: { userId: fan, promptId: ids.sample } });
    await db.star.delete({ where: { userId_promptId: { userId: fan, promptId: ids.sample } } });
  });

  it("never moves a star to another person or prompt", async () => {
    await starPrompt(fan, ids.public);
    await assert.rejects(
      db.star.update({ where: { userId_promptId: { userId: fan, promptId: ids.public } }, data: { userId: owner } }),
      /cannot be changed/,
    );
    await unstarPrompt(fan, ids.public);
  });

  it("hides an unpublished prompt from Starred and totals, keeps the star, and brings it back", async () => {
    await starPrompt(fan, ids.public);
    await setListed(ids.public, false);
    assert.ok(!(await listOwnStarred(fan, undefined)).entries.some((e) => e.kind === "card" && e.card.id === ids.public));
    const hidden = await profileStats(owner);
    assert.equal(await rowsOf(ids.public), 1);
    // Unstar still works on a prompt that is no longer listed, and reveals no count.
    assert.deepEqual(await unstarPrompt(fan, ids.public), { starred: false, starCount: null });
    await setListed(ids.public, true);
    await db.star.create({ data: { userId: fan, promptId: ids.public } });
    const shown = await profileStats(owner);
    assert.equal(shown.totalStars, hidden.totalStars + 1);
    assert.ok((await listOwnStarred(fan, undefined)).entries.some((e) => e.kind === "card" && e.card.id === ids.public));
    await unstarPrompt(fan, ids.public);
  });

  it("pages the Starred list without duplicates or gaps, and survives a tampered cursor", async () => {
    const reader = await makeUser("reader");
    const many: string[] = [];
    for (let i = 0; i < 26; i += 1) many.push(await makePrompt({ owner }));
    for (const id of many) await starPrompt(reader, id);
    const first = await listOwnStarred(reader, undefined);
    assert.ok(first.next);
    const second = await listOwnStarred(reader, first.next);
    const seen = [...first.entries, ...second.entries].flatMap((e) => (e.kind === "card" ? [e.card.id] : []));
    assert.equal(seen.length, 26);
    assert.equal(new Set(seen).size, 26);
    assert.deepEqual(new Set(seen), new Set(many));
    for (const bad of ["garbage", "x".repeat(5000), ["a", "b"], 42]) {
      const page = await listOwnStarred(reader, bad);
      assert.ok(Array.isArray(page.entries));
    }
    const marked = await withViewerStars(
      first.entries.flatMap((e) => (e.kind === "card" ? [e.card] : [])),
      reader,
    );
    assert.ok(marked.every((card) => card.starred === true));
    assert.equal((await starredIdsFor(null, many)).size, 0);
  });

  it("limits star changes per person per minute", async () => {
    const key = `stars:${fan}`;
    // A minute boundary between the prefill and the checks resets the counter,
    // which is correct behaviour; such a run is repeated rather than counted.
    let verified = false;
    for (let attempt = 0; attempt < 3 && !verified; attempt += 1) {
      await db.apiRateLimit.deleteMany({ where: { key } });
      await addToWindow(key, 60, STAR_CHANGES_PER_MINUTE);
      const results = [await status(starPrompt(fan, ids.public)), await status(unstarPrompt(fan, ids.public))];
      // Still the same window: the counter only grew (prefill plus two refused attempts).
      if ((await readWindow(key, 60)) >= STAR_CHANGES_PER_MINUTE + 2) {
        assert.deepEqual(results, [429, 429]);
        verified = true;
      } else {
        await unstarPrompt(fan, ids.public).catch(() => undefined);
      }
    }
    assert.ok(verified, "the limit was checked within one window");
    // Someone else is not affected.
    assert.equal(await status(starPrompt(fans[0], ids.public)), 0);
    await unstarPrompt(fans[0], ids.public);
  });

  it("never deadlocks when star and unstar of the same prompt race", async () => {
    for (let round = 0; round < 15; round += 1) {
      const results = await Promise.all(
        fans.slice(0, 8).flatMap((id) => [status(starPrompt(id, ids.storm)), status(unstarPrompt(id, ids.storm))]),
      );
      assert.ok(results.every((code) => code === 0), `round ${round}: ${results.join(",")}`);
    }
    assert.equal(await countOf(ids.storm), await rowsOf(ids.storm));
  });

  it("keeps counts exact when two accounts with shared stars are deleted at once", async () => {
    const a = await makeUser("gone-a");
    const b = await makeUser("gone-b");
    const shared = [ids.public, ids.crowd, ids.storm];
    const before = await Promise.all(shared.map(countOf));
    for (const id of shared) {
      await starPrompt(a, id);
      await starPrompt(b, id);
    }
    await Promise.all([db.user.delete({ where: { id: a } }), db.user.delete({ where: { id: b } })]);
    assert.deepEqual(await Promise.all(shared.map(countOf)), before);
    for (const id of shared) assert.equal(await countOf(id), await rowsOf(id));
  });

  it("removes stars with a deleted prompt", async () => {
    const doomed = await makePrompt({ owner });
    await starPrompt(fan, doomed);
    await db.prompt.delete({ where: { id: doomed } });
    assert.equal(await db.star.count({ where: { promptId: doomed } }), 0);
  });
});

describe("a banned creator's prompts", () => {
  let banned = "";
  let listing = "";

  before(async () => {
    banned = await makeUser("banned");
    listing = await makePrompt({ owner: banned, title: `Banned creator ${word}` });
    await starPrompt(fan, listing);
    await db.user.update({ where: { id: banned }, data: { banned: true } });
  });

  const slugOf = async () => (await db.prompt.findUniqueOrThrow({ where: { id: listing }, select: { slug: true } })).slug;
  const inExplore = async () =>
    (await listPublicPrompts(parseBrowseParams({}), 500)).prompts.some((card) => card.id === listing);

  it("are unlisted everywhere and cannot be starred", async () => {
    assert.equal(await inExplore(), false);
    assert.deepEqual(await listPublicCardsBySlugs([await slugOf()]), []);
    assert.equal(await getPromptDetail(await slugOf(), fan), null);
    const found = await keywordCandidates(word, {}, false);
    assert.ok(!found.some((candidate) => candidate.id === listing));
    assert.ok(found.some((candidate) => candidate.id === ids.public));
    assert.ok(!(await listOwnStarred(fan, undefined)).entries.some((e) => e.kind === "card" && e.card.id === listing));
    assert.equal(await status(starPrompt(fans[1], listing)), 404);
    await assert.rejects(db.star.create({ data: { userId: fans[2], promptId: listing } }), /prompy_star_not_allowed/);
    // Nothing is deleted.
    assert.equal(await rowsOf(listing), 1);
  });

  it("come back with their stars when the ban ends", async () => {
    await db.user.update({ where: { id: banned }, data: { banExpires: new Date(Date.now() - 1000) } });
    assert.equal(await inExplore(), true);
    assert.ok(await getPromptDetail(await slugOf(), fan));
    assert.equal((await getPromptDetail(await slugOf(), fan))?.viewer.starred, true);
    assert.ok((await listOwnStarred(fan, undefined)).entries.some((e) => e.kind === "card" && e.card.id === listing));
    assert.equal(await status(starPrompt(fans[1], listing)), 0);
  });
});
