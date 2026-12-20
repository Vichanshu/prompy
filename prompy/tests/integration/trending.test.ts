// Needs a migrated database (use a Neon test branch). Creates throwaway users, prompts, stars and
// analytics totals, and removes everything it made when it finishes.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ quiet: true });
process.env.SHOW_SAMPLE_CONTENT = "false";

const { db } = await import("@/lib/db");
const { publishForTest } = await import("../support/workflow");
const { refreshTrending } = await import("@/lib/server/trending/refresh");
const { readChart } = await import("@/lib/server/trending/read");
const { SPARK_DAYS } = await import("@/lib/trending/rules");

const run = randomBytes(4).toString("hex");
const prefix = `zz-trend-${run}`;
const userIds: string[] = [];
const ids: Record<string, string> = {};

async function makeUser(label: string, options: { verified?: boolean; banned?: boolean } = {}) {
  const id = `${prefix}-${label}`;
  await db.user.create({
    data: { id, name: `Trend ${label}`, email: `${id}@trend-test.invalid`, emailVerified: options.verified ?? true, banned: options.banned ?? false },
  });
  userIds.push(id);
  return id;
}

async function makePrompt(owner: string, label: string, state: "published" | "archived" | "draft" = "published", seed = false) {
  const prompt = await db.prompt.create({
    data: { slug: `${prefix}-${label}`, ownerId: owner, type: "prompt", isSeed: seed, starCount: 0 },
  });
  const revision = await db.promptRevision.create({
    data: { promptId: prompt.id, version: 1, authorId: owner, title: `Trend ${label}`, body: { create: { body: "body" } } },
  });
  if (state === "draft") return prompt.id;
  await publishForTest(db, prompt.id, revision.id);
  if (state === "archived") await db.prompt.update({ where: { id: prompt.id }, data: { status: "archived" } });
  return prompt.id;
}

const star = (userId: string, promptId: string, hoursAgo = 0) =>
  db.star.create({ data: { userId, promptId, createdAt: new Date(Date.now() - hoursAgo * 3_600_000) } });

/** Viewer and copier totals for a prompt, on yesterday's UTC day. */
async function analytics(promptId: string, viewers: number, copiers: number) {
  const day = new Date(Date.now() - 86_400_000);
  const dayOnly = new Date(`${day.toISOString().slice(0, 10)}T00:00:00Z`);
  for (const [metric, total] of [["prompt_viewers", viewers], ["prompt_viewers_copied", copiers]] as const) {
    await db.analyticsDaily.create({ data: { day: dayOnly, metric, dimension: "prompt", label: promptId, total: BigInt(total) } });
  }
}

const chart = async (period: "week" | "month" = "week") =>
  (await db.trendingRank.findMany({ where: { period, promptId: { in: Object.values(ids) } }, orderBy: { rank: "asc" } })).map((row) => row.promptId);

before(async () => {
  const owner = await makeUser("owner");
  const banned = await makeUser("banned");
  const fans: string[] = [];
  for (let i = 0; i < 6; i += 1) fans.push(await makeUser(`fan${i}`));
  const unverified = await makeUser("unverified", { verified: false });

  ids.hot = await makePrompt(owner, "hot");
  ids.warm = await makePrompt(owner, "warm");
  ids.ownStar = await makePrompt(owner, "ownstar");
  ids.unverifiedStar = await makePrompt(owner, "unverifiedstar");
  ids.archived = await makePrompt(owner, "archived");
  ids.sample = await makePrompt(owner, "sample", "published", true);
  ids.draft = await makePrompt(owner, "draft", "draft");
  ids.bannedCreator = await makePrompt(banned, "bannedcreator");

  // hot: 3 stars (9) + 2 copiers = 11. warm: 1 star (3) + 1 copier = 4.
  for (const fan of fans.slice(0, 3)) await star(fan, ids.hot);
  await analytics(ids.hot, 20, 2);
  await star(fans[0], ids.warm);
  await analytics(ids.warm, 12, 1);
  // The owner's own star and an unverified account's star do not count.
  await star(owner, ids.ownStar);
  await star(unverified, ids.unverifiedStar);
  await analytics(ids.ownStar, 30, 0);
  await analytics(ids.unverifiedStar, 30, 0);
  // Not publicly listed: never ranked, whatever they earn. They gain their stars while listed
  // (the database refuses a star on an unlisted prompt), then are taken out of the listing.
  for (const key of ["archived", "sample", "bannedCreator"]) {
    for (const fan of fans.slice(0, 3)) await star(fan, ids[key]);
    await analytics(ids[key], 50, 5);
  }
  await db.prompt.update({ where: { id: ids.archived }, data: { status: "archived" } });
  await db.user.update({ where: { id: banned }, data: { banned: true } });
});

after(async () => {
  const all = Object.values(ids);
  await db.analyticsDaily.deleteMany({ where: { dimension: "prompt", label: { in: all } } });
  await db.trendingRank.deleteMany({ where: { promptId: { in: all } } });
  await db.prompt.deleteMany({ where: { slug: { startsWith: prefix } } });
  await db.user.deleteMany({ where: { id: { in: userIds } } });
  await db.$disconnect();
});

describe("the nightly trending build", () => {
  it("ranks by three times the new stars plus the people who copied", async () => {
    await refreshTrending(false);
    assert.deepEqual(await chart(), [ids.hot, ids.warm]);
    const rows = await db.trendingRank.findMany({ where: { period: "week", promptId: { in: [ids.hot, ids.warm] } }, orderBy: { rank: "asc" } });
    assert.deepEqual(rows.map((row) => [row.score, row.stars, row.copiers]), [[11, 3, 2], [4, 1, 1]]);
  });

  it("leaves out prompts that are not public, own stars and unverified stars", async () => {
    const ranked = await chart();
    for (const key of ["ownStar", "unverifiedStar", "archived", "sample", "draft", "bannedCreator"]) {
      assert.ok(!ranked.includes(ids[key]), `${key} must not be ranked`);
    }
  });

  it("keeps fourteen days of stars, with today last", async () => {
    const row = await db.trendingRank.findUniqueOrThrow({ where: { period_promptId: { period: "week", promptId: ids.hot } } });
    assert.equal(row.spark.length, SPARK_DAYS);
    assert.equal(row.spark[SPARK_DAYS - 1], 3);
    assert.equal(row.spark.reduce((sum, value) => sum + value, 0), 3);
  });

  it("is new on the first build, and a rerun the same day keeps that", async () => {
    await refreshTrending(false);
    const row = await db.trendingRank.findUniqueOrThrow({ where: { period_promptId: { period: "week", promptId: ids.hot } } });
    assert.equal(row.prevRank, null);
  });

  it("compares with the chart as it stood on the first build of a new day", async () => {
    await db.$executeRaw`UPDATE "trending_rank" SET "computed_on" = "computed_on" - 1 WHERE "prompt_id" IN (${ids.hot}::uuid, ${ids.warm}::uuid)`;
    await refreshTrending(false);
    const rows = await db.trendingRank.findMany({ where: { period: "week", promptId: { in: [ids.hot, ids.warm] } }, orderBy: { rank: "asc" } });
    assert.deepEqual(rows.map((row) => [row.rank, row.prevRank]), [[rows[0].rank, rows[0].rank], [rows[1].rank, rows[1].rank]]);
  });

  it("keeps the old chart when a swap is rolled back", async () => {
    const before = await chart();
    await assert.rejects(
      db.$transaction(async (tx) => {
        await tx.trendingRank.deleteMany({ where: { period: "week" } });
        throw new Error("build failed");
      }),
    );
    assert.deepEqual(await chart(), before);
  });
});

describe("reading the chart", () => {
  it("drops a prompt that was taken down since the build", async () => {
    const before = await readChart("week", undefined, 1);
    assert.ok(before.entries.some((entry) => entry.card.id === ids.hot));
    await db.prompt.update({ where: { id: ids.hot }, data: { status: "archived" } });
    try {
      const after = await readChart("week", undefined, 1);
      assert.ok(!after.entries.some((entry) => entry.card.id === ids.hot), "a takedown shows at once, before the next build");
      assert.equal(after.total, before.total - 1);
    } finally {
      await db.prompt.update({ where: { id: ids.hot }, data: { status: "published" } });
    }
  });

  it("filters by hub on read", async () => {
    const none = await readChart("week", `no-such-hub-${run}`, 1);
    assert.equal(none.entries.length, 0);
    assert.equal(none.total, 0);
  });

  it("numbers the places of the page being shown", async () => {
    const page = await readChart("week", undefined, 1);
    assert.deepEqual(page.entries.map((entry) => entry.position), page.entries.map((_, index) => index + 1));
  });
});

describe("the table's own rules", () => {
  const insert = (period: string, rank: number, spark: string) =>
    db.$executeRawUnsafe(
      `INSERT INTO "trending_rank" ("period", "prompt_id", "rank", "score", "stars", "copiers", "viewers", "spark", "computed_on")
       VALUES ('${period}', '${ids.draft}', ${rank}, 3, 1, 0, 5, ${spark}, CURRENT_DATE)`,
    );

  it("refuses an unknown period, a bad rank and a spark of the wrong length", async () => {
    await assert.rejects(insert("year", 1, `ARRAY[${new Array(14).fill(0).join(",")}]`));
    await assert.rejects(insert("week", 0, `ARRAY[${new Array(14).fill(0).join(",")}]`));
    // Rank 1000 is free, so only the spark rule can refuse these two.
    await assert.rejects(insert("week", 1000, "ARRAY[1,2,3]"), /trending_rank_spark/);
    await assert.rejects(insert("week", 1000, `ARRAY[${new Array(13).fill(0).join(",")},-1]`), /trending_rank_spark/);
  });

  it("allows one prompt per rank in a period", async () => {
    const taken = await db.trendingRank.findFirstOrThrow({ where: { period: "week", promptId: ids.hot } });
    await assert.rejects(insert("week", taken.rank, `ARRAY[${new Array(14).fill(0).join(",")}]`));
  });
});
