// Needs a migrated database. Creates throwaway users, hubs and requests and removes
// everything it made when it finishes.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ quiet: true });

const { db } = await import("@/lib/db");
const { fileHubRequest, listOwnHubRequests } = await import("@/lib/server/hub-requests");
const { HUB_REQUEST_MESSAGES, HUB_REQUEST_OPEN_LIMIT, HUB_REQUEST_PER_DAY } = await import("@/lib/hubs/request-validation");

const run = randomBytes(4).toString("hex");
const prefix = `zz-hubreq-${run}`;
const userIds: string[] = [];
const reason = "Prompts for this do not fit any existing hub.";

const status = (promise: Promise<unknown>) =>
  promise.then(() => 0, (error: { status?: number }) => error.status ?? -1);

async function makeUser(label: string) {
  const id = `${prefix}-${label}`;
  await db.user.create({ data: { id, name: label, email: `${id}@hubreq-test.invalid`, emailVerified: true } });
  userIds.push(id);
  return id;
}

/** A request closed by hand, to free the member's open slots. */
const decideAll = (userId: string, to: "accepted" | "declined") =>
  db.$executeRaw`UPDATE "hub_request" SET "status" = ${to}::hub_request_status, "handled_at" = now(), "updated_at" = now() WHERE "requester_id" = ${userId} AND "status" = 'open'`;

before(async () => {
  await db.$executeRaw`DELETE FROM "api_rate_limit" WHERE "key" LIKE ${`hub-requests:user:${prefix}%`}`;
});

after(async () => {
  await db.hub.deleteMany({ where: { slug: { startsWith: prefix } } });
  await db.hubRequest.deleteMany({ where: { requesterId: { in: userIds } } });
  await db.$executeRaw`DELETE FROM "api_rate_limit" WHERE "key" LIKE ${`hub-requests:user:${prefix}%`}`;
  await db.user.deleteMany({ where: { id: { in: userIds } } });
  await db.$disconnect();
});

describe("filing a hub request", () => {
  it("stores an open request for the signed-in member only", async () => {
    const userId = await makeUser("a");
    const filed = await fileHubRequest(userId, { name: `  ${prefix} Cooking `, reason });
    assert.equal(filed.status, "open");
    const row = await db.hubRequest.findUniqueOrThrow({ where: { id: filed.id } });
    assert.equal(row.requesterId, userId);
    assert.equal(row.name, `${prefix} Cooking`);
    assert.equal(row.nameKey, `${prefix} cooking`.toLowerCase());
    assert.equal(row.status, "open");
    assert.equal(row.handledById, null);
  });

  it("refuses bad input with 400 and never stores it", async () => {
    const userId = await makeUser("bad");
    assert.equal(await status(fileHubRequest(userId, { name: "x", reason })), 400);
    assert.equal(await status(fileHubRequest(userId, { name: `${prefix} ok`, reason: "short" })), 400);
    assert.equal(await status(fileHubRequest(userId, { name: `${prefix} ok`, reason, status: "accepted" })), 400);
    assert.equal(await db.hubRequest.count({ where: { requesterId: userId } }), 0);
  });

  it("answers 409 for the same name still waiting, ignoring case and spacing, and uses no daily quota", async () => {
    const userId = await makeUser("repeat");
    await fileHubRequest(userId, { name: `${prefix} Gardening`, reason });
    assert.equal(await status(fileHubRequest(userId, { name: `  ${prefix.toUpperCase()}   gardening`, reason })), 409);
    const used = await db.$queryRaw<{ count: number }[]>`SELECT "count" FROM "api_rate_limit" WHERE "key" = ${`hub-requests:user:${userId}`}`;
    assert.equal(Number(used[0]?.count), 1);
  });

  it("lets two different members ask for the same name", async () => {
    const one = await makeUser("same1");
    const two = await makeUser("same2");
    await fileHubRequest(one, { name: `${prefix} Travel`, reason });
    await fileHubRequest(two, { name: `${prefix} Travel`, reason });
    assert.equal(await db.hubRequest.count({ where: { nameKey: `${prefix} travel`.toLowerCase() } }), 2);
  });

  it("refuses a name that is already a hub, even in other capitals", async () => {
    const userId = await makeUser("exists");
    await db.hub.create({ data: { slug: `${prefix}-music`, name: `${prefix} Music`, description: "" } });
    assert.equal(await status(fileHubRequest(userId, { name: `${prefix.toUpperCase()} MUSIC`, reason })), 409);
    assert.equal(await db.hubRequest.count({ where: { requesterId: userId } }), 0);
  });

  it("refuses a name that matches an existing hub whose own name has extra inner spaces", async () => {
    const userId = await makeUser("spaces");
    await db.hub.create({ data: { slug: `${prefix}-home`, name: `${prefix} Home  Cooking`, description: "" } });
    assert.equal(await status(fileHubRequest(userId, { name: `${prefix} home cooking`, reason })), 409);
    assert.equal(await db.hubRequest.count({ where: { requesterId: userId } }), 0);
  });

  it("keeps a member to three waiting requests, then frees a slot once one is decided", async () => {
    const userId = await makeUser("limit");
    for (let i = 0; i < HUB_REQUEST_OPEN_LIMIT; i += 1) {
      await fileHubRequest(userId, { name: `${prefix} limit ${i}`, reason });
    }
    assert.equal(await status(fileHubRequest(userId, { name: `${prefix} limit extra`, reason })), 429);
    await decideAll(userId, "declined");
    await fileHubRequest(userId, { name: `${prefix} limit extra`, reason });
  });

  it("allows only a few new requests a day, counted from the first", async () => {
    const userId = await makeUser("daily");
    for (let i = 0; i < HUB_REQUEST_PER_DAY; i += 1) {
      await fileHubRequest(userId, { name: `${prefix} day ${i}`, reason });
      await decideAll(userId, "declined");
    }
    const refused = await fileHubRequest(userId, { name: `${prefix} day over`, reason }).then(
      () => null,
      (error: { status?: number; message?: string }) => error,
    );
    assert.equal(refused?.status, 429);
    assert.equal(refused?.message, HUB_REQUEST_MESSAGES.rateLimited);
  });
});

describe("what the member can see", () => {
  it("lists only their own requests, with the admin's note once decided", async () => {
    const mine = await makeUser("mine");
    const other = await makeUser("other");
    const a = await fileHubRequest(mine, { name: `${prefix} Mine one`, reason });
    await fileHubRequest(other, { name: `${prefix} Their one`, reason });
    await db.$executeRaw`UPDATE "hub_request" SET "status" = 'declined', "handled_at" = now(), "updated_at" = now(), "resolution_note" = 'Too narrow for a hub.' WHERE "id" = ${a.id}::uuid`;
    const list = await listOwnHubRequests(mine);
    assert.equal(list.length, 1);
    assert.equal(list[0]!.name, `${prefix} Mine one`);
    assert.equal(list[0]!.status, "declined");
    assert.equal(list[0]!.note, "Too narrow for a hub.");
    assert.equal(JSON.stringify(list).includes("requesterId"), false);
  });

  it("still shows an old request decided after many newer ones, by decision time", async () => {
    const userId = await makeUser("old");
    const first = await fileHubRequest(userId, { name: `${prefix} Old one`, reason });
    // Twelve newer requests, decided a day ago: more than the latest-10 window. The database allows
    // three waiting at once (the first is still waiting), so they go in two at a time and are decided.
    for (let round = 0; round < 6; round += 1) {
      for (let k = 0; k < 2; k += 1) {
        await db.$executeRaw`INSERT INTO "hub_request" ("id", "requester_id", "name", "name_key", "reason", "updated_at") VALUES (uuidv7(), ${userId}, ${`${prefix} newer ${round}-${k}`}, 'x', ${reason}, now())`;
      }
      await db.$executeRaw`UPDATE "hub_request" SET "status" = 'declined', "handled_at" = now() - interval '1 day', "updated_at" = now() - interval '1 day' WHERE "requester_id" = ${userId} AND "status" = 'open' AND "id" <> ${first.id}::uuid`;
    }
    assert.equal(await db.hubRequest.count({ where: { requesterId: userId, status: "declined" } }), 12);
    await db.$executeRaw`UPDATE "hub_request" SET "status" = 'accepted', "handled_at" = now(), "updated_at" = now(), "resolution_note" = 'Added.' WHERE "id" = ${first.id}::uuid`;
    const list = await listOwnHubRequests(userId);
    const old = list.find((item) => item.id === first.id);
    assert.equal(old?.status, "accepted");
    assert.equal(old?.note, "Added.");
    assert.ok(list.length <= 10 + HUB_REQUEST_OPEN_LIMIT);
  });

  it("does not show a note while the request is still waiting", async () => {
    const userId = await makeUser("pending");
    const filed = await fileHubRequest(userId, { name: `${prefix} Pending`, reason });
    await db.$executeRaw`UPDATE "hub_request" SET "resolution_note" = 'draft note' WHERE "id" = ${filed.id}::uuid`;
    assert.equal((await listOwnHubRequests(userId))[0]!.note, null);
  });
});

describe("what the database enforces by itself", () => {
  it("refuses a too-short reason and a name with stray spaces even if the app were bypassed", async () => {
    const userId = await makeUser("raw");
    await assert.rejects(
      db.$executeRaw`INSERT INTO "hub_request" ("id", "requester_id", "name", "name_key", "reason", "updated_at") VALUES (uuidv7(), ${userId}, 'Raw name', 'x', 'short', now())`,
      /hub_request_reason_length/,
    );
    const ok = await db.$queryRaw<{ name: string; name_key: string }[]>`
      INSERT INTO "hub_request" ("id", "requester_id", "name", "name_key", "reason", "updated_at")
      VALUES (uuidv7(), ${userId}, '  Raw    Name ', 'ignored', ${reason}, now()) RETURNING "name", "name_key"`;
    assert.equal(ok[0]!.name, "Raw Name");
    assert.equal(ok[0]!.name_key, "raw name");
  });

  it("only starts a request as open, and freezes it once decided", async () => {
    const userId = await makeUser("frozen");
    await assert.rejects(
      db.$executeRaw`INSERT INTO "hub_request" ("id", "requester_id", "name", "name_key", "reason", "status", "handled_at", "updated_at") VALUES (uuidv7(), ${userId}, 'Sneaky', 'x', ${reason}, 'accepted', now(), now())`,
      /prompy_hub_request_new_open/,
    );
    const filed = await fileHubRequest(userId, { name: `${prefix} Freeze`, reason });
    await decideAll(userId, "accepted");
    await assert.rejects(
      db.$executeRaw`UPDATE "hub_request" SET "status" = 'open', "handled_at" = NULL WHERE "id" = ${filed.id}::uuid`,
      /prompy_hub_request_frozen/,
    );
  });

  it("lets a handler's account be removed from a decided request, and nothing else change", async () => {
    const userId = await makeUser("owner");
    const handler = await makeUser("handler");
    const filed = await fileHubRequest(userId, { name: `${prefix} Handled`, reason });
    await db.$executeRaw`UPDATE "hub_request" SET "status" = 'accepted', "handled_by" = ${handler}, "handled_at" = now(), "updated_at" = now(), "resolution_note" = 'ok' WHERE "id" = ${filed.id}::uuid`;
    await assert.rejects(db.$executeRaw`UPDATE "hub_request" SET "resolution_note" = 'changed' WHERE "id" = ${filed.id}::uuid`, /prompy_hub_request_frozen/);
    await db.user.delete({ where: { id: handler } });
    userIds.splice(userIds.indexOf(handler), 1);
    const row = await db.hubRequest.findUniqueOrThrow({ where: { id: filed.id } });
    assert.equal(row.handledById, null);
    assert.equal(row.status, "accepted");
    assert.equal(row.resolutionNote, "ok");
  });

  it("does not let the requester or name change while open", async () => {
    const userId = await makeUser("edit");
    const filed = await fileHubRequest(userId, { name: `${prefix} Edit`, reason });
    await assert.rejects(
      db.$executeRaw`UPDATE "hub_request" SET "name" = 'Other name' WHERE "id" = ${filed.id}::uuid`,
      /prompy_hub_request_frozen/,
    );
  });
});
