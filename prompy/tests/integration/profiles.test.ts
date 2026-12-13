// Needs a migrated database. Creates throwaway users and prompts and removes
// everything it made when it finishes.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ quiet: true });
process.env.SHOW_SAMPLE_CONTENT = "false";

const { db } = await import("@/lib/db");
const { ensureProfile, getOwnProfile, updateOwnProfile } = await import("@/lib/server/profiles");
const { follow, unfollow } = await import("@/lib/server/follows");
const { getPublicProfile, listCollection, listTopPerforming, listCreators, CREATORS_MAX_PAGE } = await import("@/lib/server/public-profiles");
const { chooseAvatarSeed, resetOwnAvatar } = await import("@/lib/server/avatars");

const run = randomBytes(4).toString("hex");
const users = {
  owner: { id: `zz-prof-owner-${run}`, name: "Profile Owner" },
  fan: { id: `zz-prof-fan-${run}`, name: "Profile Fan" },
  other: { id: `zz-prof-other-${run}`, name: "Profile Other" },
};
const status = (promise: Promise<unknown>) =>
  promise.then(() => 0, (error: { status?: number }) => error.status ?? -1);
const handleOf = async (userId: string) =>
  (await db.profile.findUniqueOrThrow({ where: { userId }, select: { handle: true } })).handle;

async function makePrompt(options: {
  type: "prompt" | "skill" | "workflow";
  publish: boolean;
  stars?: string[];
  seed?: boolean;
}) {
  const prompt = await db.prompt.create({
    data: { slug: `zz-prof-${run}-${randomBytes(3).toString("hex")}`, ownerId: users.owner.id, type: options.type, isSeed: options.seed ?? false },
  });
  const revision = await db.promptRevision.create({
    data: {
      promptId: prompt.id,
      version: 1,
      authorId: users.owner.id,
      title: `Profile test ${options.type}`,
      body: { create: { body: `secret-body-${run}` } },
    },
  });
  if (options.publish) {
    const now = new Date();
    await db.promptRevision.update({
      where: { id: revision.id },
      data: { state: "approved", submittedAt: now, approvedAt: now },
    });
    await db.prompt.update({
      where: { id: prompt.id },
      data: { visibility: "public", status: "published", publishedRevisionId: revision.id, publishedAt: now },
    });
  }
  for (const userId of options.stars ?? []) await db.star.create({ data: { userId, promptId: prompt.id } });
  return prompt.id;
}

const ids: Record<string, string> = {};

before(async () => {
  for (const user of Object.values(users)) {
    await db.user.create({ data: { id: user.id, name: user.name, email: `${user.id}@profile-test.invalid`, emailVerified: true } });
    await ensureProfile(user);
  }
  ids.topPrompt = await makePrompt({ type: "prompt", publish: true, stars: [users.fan.id, users.other.id] });
  ids.lowPrompt = await makePrompt({ type: "prompt", publish: true, stars: [users.fan.id] });
  ids.skill = await makePrompt({ type: "skill", publish: true });
  ids.draft = await makePrompt({ type: "prompt", publish: false });
  ids.sample = await makePrompt({ type: "prompt", publish: true, stars: [users.fan.id], seed: true });
});

after(async () => {
  const userIds = Object.values(users).map((user) => user.id);
  await db.prompt.deleteMany({ where: { ownerId: { in: userIds } } });
  await db.user.deleteMany({ where: { id: { in: userIds } } });
  await db.$disconnect();
});

describe("profiles against the database", () => {
  it("gives every new profile its own stored avatar seed", async () => {
    const [a, b] = await Promise.all([getOwnProfile(users.owner), getOwnProfile(users.fan)]);
    assert.equal(a.avatar.kind, "generated");
    assert.notEqual(a.avatar.src, b.avatar.src);
    // Reading again never changes it.
    assert.equal((await getOwnProfile(users.owner)).avatar.src, a.avatar.src);
  });

  it("totals stars over public, non-sample items only", async () => {
    const profile = await getPublicProfile(await handleOf(users.owner.id), null);
    assert.ok(profile);
    assert.equal(profile.stats.totalStars, 3);
    assert.equal(profile.stats.published, 3);
    assert.deepEqual(profile.stats.byKind, { prompts: 2, skills: 1, workflows: 0 });
    assert.equal(profile.viewer.isOwner, false);
  });

  it("orders top performing by stars and never includes drafts", async () => {
    const top = await listTopPerforming(users.owner.id);
    assert.deepEqual(top.prompts.map((card) => card.id), [ids.topPrompt, ids.lowPrompt]);
    assert.equal(top.skills.length, 1);
    assert.equal(top.workflows.length, 0);
    assert.ok(!JSON.stringify(top).includes(`secret-body-${run}`));
  });

  it("refuses owner-only tabs to anyone else, before any query", async () => {
    for (const tab of ["private", "purchased", "starred"] as const) {
      assert.equal(await listCollection(users.owner.id, users.fan.id, "prompts", tab, undefined), null);
      assert.equal(await listCollection(users.owner.id, null, "prompts", tab, undefined), null);
    }
    const mine = await listCollection(users.owner.id, users.owner.id, "prompts", "private", undefined);
    assert.deepEqual(mine?.entries.map((entry) => entry.kind === "private" && entry.item.id), [ids.draft]);
  });

  it("lists only still-public items in the starred tab", async () => {
    const starred = await listCollection(users.fan.id, users.fan.id, "prompts", "starred", undefined);
    const shown = starred?.entries.map((entry) => entry.kind === "card" && entry.card.id) ?? [];
    assert.ok(shown.includes(ids.topPrompt));
    assert.ok(!shown.includes(ids.sample), "samples stay hidden when SHOW_SAMPLE_CONTENT is false");
  });

  it("keeps follower counts exact through repeats, races and unfollows", async () => {
    const handle = await handleOf(users.owner.id);
    await Promise.all([follow(users.fan, handle), follow(users.fan, handle), follow(users.other, handle)]);
    let profile = await getPublicProfile(handle, users.fan.id);
    assert.equal(profile?.followerCount, 2);
    assert.equal(profile?.viewer.following, true);
    const fan = await db.profile.findUniqueOrThrow({ where: { userId: users.fan.id } });
    assert.equal(fan.followingCount, 1);
    await unfollow(users.fan, handle);
    await unfollow(users.fan, handle);
    profile = await getPublicProfile(handle, users.fan.id);
    assert.equal(profile?.followerCount, 1);
    assert.equal(profile?.viewer.following, false);
  });

  it("refuses self-follow in the app and in the database", async () => {
    assert.equal(await status(follow(users.owner, await handleOf(users.owner.id))), 400);
    await assert.rejects(db.follow.create({ data: { followerId: users.owner.id, followeeId: users.owner.id } }));
  });

  it("changes usernames case-insensitively once per cooldown", async () => {
    const wanted = `zz_${run}_name`;
    const saved = await updateOwnProfile(users.other.id, { displayName: "Other", bio: "", handle: wanted.toUpperCase() });
    assert.equal(saved.handle, wanted);
    assert.ok(saved.handleLockedUntil);
    // Same name in another case for someone else: taken.
    assert.equal(await status(updateOwnProfile(users.fan.id, { displayName: "Fan", bio: "", handle: wanted.toUpperCase() })), 409);
    // Second change inside 30 days: refused.
    assert.equal(await status(updateOwnProfile(users.other.id, { displayName: "Other", bio: "", handle: `zz_${run}_two` })), 409);
    // Reserved and malformed: refused.
    assert.equal(await status(updateOwnProfile(users.fan.id, { displayName: "Fan", bio: "", handle: "admin" })), 400);
    assert.equal(await status(updateOwnProfile(users.fan.id, { displayName: "Fan", bio: "", handle: "bad name" })), 400);
    // Looking up by any case finds the profile.
    assert.equal((await getPublicProfile(wanted.toUpperCase(), null))?.handle, wanted);
  });

  it("lets two parallel changes past the cooldown check at most once", async () => {
    const results = await Promise.all(
      ["a", "b"].map((suffix) =>
        status(updateOwnProfile(users.fan.id, { displayName: "Fan", bio: "", handle: `zz_${run}_${suffix}` })),
      ),
    );
    assert.deepEqual(results.sort(), [0, 409]);
  });

  it("switches generated seeds and validates them", async () => {
    const seed = `Seed_${run}_abcdef`;
    const profile = await chooseAvatarSeed(users.owner, seed);
    assert.equal(profile.avatar.src, `/avatars/voxel/${seed}`);
    assert.equal(await status(chooseAvatarSeed(users.owner, "<svg onload=alert(1)>")), 400);
    assert.equal((await resetOwnAvatar(users.owner)).avatar.src, `/avatars/voxel/${seed}`);
    await assert.rejects(db.profile.update({ where: { userId: users.owner.id }, data: { avatarKey: "evil/key", avatarVersion: 1 } }));
  });

  it("hides banned accounts", async () => {
    await db.user.update({ where: { id: users.other.id }, data: { banned: true } });
    assert.equal(await getPublicProfile(await handleOf(users.other.id), null), null);
    await db.user.update({ where: { id: users.other.id }, data: { banned: false } });
  });

  it("lists creators with public work, wherever they rank", async () => {
    // Walk every page: the shared database may hold many better-starred creators.
    const handles: string[] = [];
    for (let page = 1; page <= CREATORS_MAX_PAGE; page++) {
      const result = await listCreators(page);
      handles.push(...result.creators.map((creator) => creator.handle));
      if (!result.hasMore) break;
    }
    assert.ok(handles.includes(await handleOf(users.owner.id)));
    assert.ok(!handles.includes(await handleOf(users.fan.id)), "no public work, not listed");
    assert.ok(!handles.includes(await handleOf(users.other.id)), "no public work, not listed");
  });

  it("puts Prompy team authors first on page one, before paging", async () => {
    await db.profile.update({ where: { userId: users.owner.id }, data: { isOfficial: true } });
    try {
      const { creators } = await listCreators(1);
      const firstRegular = creators.findIndex((creator) => !creator.official);
      const lastOfficial = creators.map((creator) => creator.official).lastIndexOf(true);
      assert.ok(firstRegular === -1 || lastOfficial < firstRegular);
      assert.ok(creators.some((creator) => creator.official && creator.displayName === users.owner.name));
    } finally {
      await db.profile.update({ where: { userId: users.owner.id }, data: { isOfficial: false } });
    }
  });

  it("does not deadlock when two people follow each other at once", async () => {
    const [fanHandle, otherHandle] = await Promise.all([handleOf(users.fan.id), handleOf(users.other.id)]);
    for (let round = 0; round < 3; round++) {
      await Promise.all([follow(users.fan, otherHandle), follow(users.other, fanHandle)]);
      await Promise.all([unfollow(users.fan, otherHandle), unfollow(users.other, fanHandle)]);
    }
    const rows = await db.follow.count({
      where: { followerId: { in: [users.fan.id, users.other.id] }, followeeId: { in: [users.fan.id, users.other.id] } },
    });
    assert.equal(rows, 0);
  });
});
