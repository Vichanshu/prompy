/**
 * Hubs and tags through the same server code the actions call, against a Neon TEST
 * branch (never production). Run: DATABASE_URL=<test branch> npm run test:db
 */
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import pg from "pg";

process.env.ADMIN_AUTH_SECRET = "test-secret-".padEnd(48, "x");
process.env.ADMIN_URL = "http://localhost:3100";
process.env.ADMIN_DB_ENVIRONMENT = "test";

const url = process.env.DATABASE_URL;
if (!url || /ep-curly-mode/.test(url)) throw new Error("Set DATABASE_URL to a Neon TEST branch.");

const { db } = await import("@/lib/db");
const tax = await import("@/lib/server/taxonomy");
const { taxonomyErrorKey } = await import("@/lib/taxonomy/rules");

const pool = new pg.Pool({ connectionString: process.env.FIXTURE_DATABASE_URL ?? url, max: 3 });
const tag = `tx${Date.now().toString(36)}`;
const U = { admin: `${tag}-adm`, superadmin: `${tag}-sup`, reviewer: `${tag}-rev`, plain: `${tag}-plain`, banned: `${tag}-ban` };
const roleOf: Record<string, string> = { [U.admin]: "admin", [U.superadmin]: "superadmin", [U.reviewer]: "reviewer", [U.banned]: "admin" };
const base = { name: "Base", description: "", imageKey: "", sortOrder: 5, active: true };

const refusal = (promise: Promise<unknown>) => promise.then(() => "", (error: unknown) => taxonomyErrorKey(error) ?? (error as { code?: string }).code ?? String((error as Error).message));
const hubRow = async (id: string) => (await pool.query(`SELECT * FROM "hub" WHERE "id" = $1`, [id])).rows[0];
const tagRow = async (id: string) => (await pool.query(`SELECT * FROM "tag" WHERE "id" = $1`, [id])).rows[0];
const audit = async (action: string, target: string) =>
  (await pool.query(`SELECT "actor_id", "data" FROM "audit_log" WHERE "action" = $1 AND "target_id" = $2 ORDER BY "id"`, [action, target])).rows;
const newTag = async (name: string, kind = "topic") =>
  (await pool.query(`INSERT INTO "tag" ("id", "slug", "name", "kind") VALUES (uuidv7(), $1, $2, $3::tag_kind) RETURNING "id"`, [`${tag}-${name.toLowerCase().replace(/\W+/g, "-")}`, name, kind])).rows[0].id as string;
/** A prompt version that uses the hub and tags, so deletes of either are refused. */
async function useIt(hubId: string | null, tagIds: string[], published = false) {
  const prompt = (await pool.query(`INSERT INTO "prompt" ("id", "slug", "owner_id", "updated_at") VALUES (uuidv7(), $1, $2, now()) RETURNING "id"`, [`${tag}-p${Math.random().toString(36).slice(2, 8)}`, U.plain])).rows[0].id as string;
  const revision = (await pool.query(
    `INSERT INTO "prompt_revision" ("id", "prompt_id", "version", "title", "summary", "content_hash", "hub_id", "updated_at") VALUES (uuidv7(), $1, 1, 'T', 'S', $2, $3, now()) RETURNING "id"`,
    [prompt, `${tag}-${Math.random()}`, hubId],
  )).rows[0].id as string;
  for (const t of tagIds) await pool.query(`INSERT INTO "revision_tag" ("revision_id", "tag_id") VALUES ($1, $2)`, [revision, t]);
  if (published) {
    await pool.query(`UPDATE "prompt_revision" SET "state" = 'submitted', "submitted_at" = now() WHERE "id" = $1`, [revision]);
    await pool.query(`UPDATE "prompt" SET "status" = 'submitted', "visibility" = 'public' WHERE "id" = $1`, [prompt]);
    await pool.query(`SELECT "prompy_review_approve"($1, $2, NULL)`, [revision, U.admin]);
  }
  return { prompt, revision };
}

before(async () => {
  for (const id of Object.values(U)) {
    await pool.query(
      `INSERT INTO "user" ("id", "name", "email", "email_verified", "role", "banned", "created_at", "updated_at") VALUES ($1, $1, $2, true, $3, $4, now(), now())`,
      [id, `${id}@taxonomy-test.invalid`, roleOf[id] ?? "user", id === U.banned],
    );
  }
});

after(async () => {
  await pool.query(`DELETE FROM "hub_request" WHERE "requester_id" LIKE $1`, [`${tag}%`]).catch(() => {});
  await pool.query(`DELETE FROM "prompt" WHERE "slug" LIKE $1`, [`${tag}%`]).catch(() => {});
  await pool.query(`DELETE FROM "hub" WHERE "slug" LIKE $1`, [`${tag}%`]).catch(() => {});
  await pool.query(`DELETE FROM "tag" WHERE "slug" LIKE $1`, [`${tag}%`]).catch(() => {});
  await pool.query(`DELETE FROM "user" WHERE "id" LIKE $1`, [`${tag}%`]).catch(() => {});
  await pool.end();
  await db.$disconnect();
});

describe("hubs", () => {
  it("adds a hub, audited, and the usage view lists it", async () => {
    const id = await tax.createHub(U.admin, `${tag}-add`, { ...base, name: `${tag} Add`, description: "Words", imageKey: "categories.webp" });
    const row = await hubRow(id);
    assert.equal(row.slug, `${tag}-add`);
    assert.equal(row.image_key, "categories.webp");
    assert.equal(row.is_active, true);
    const entries = await audit("hub.create", id);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].actor_id, U.admin);
    assert.equal(entries[0].data.after.name, `${tag} Add`);
    const view = await tax.getHub(id);
    assert.equal(view?.revisions, 0);
    assert.equal(view?.publishedPrompts, 0);
    assert.ok((await tax.listHubs()).some((h) => h.hubId === id));
  });

  it("edits a hub and never touches its slug; the audit keeps before and after", async () => {
    const id = await tax.createHub(U.admin, `${tag}-edit`, { ...base, name: `${tag} Edit` });
    const loaded = (await tax.getHub(id))!;
    await tax.updateHub(U.superadmin, id, loaded.updatedAt, { ...base, name: `${tag} Edited`, description: "New", imageKey: "observatory.webp", sortOrder: 9, active: false });
    const row = await hubRow(id);
    assert.equal(row.slug, `${tag}-edit`);
    assert.equal(row.name, `${tag} Edited`);
    assert.equal(row.is_active, false);
    assert.ok(row.updated_at > loaded.updatedAt);
    const [entry] = await audit("hub.update", id);
    assert.equal(entry.actor_id, U.superadmin);
    assert.equal(entry.data.before.name, `${tag} Edit`);
    assert.equal(entry.data.after.isActive, false);
  });

  it("refuses a stale edit and a stale delete, and changes nothing", async () => {
    const id = await tax.createHub(U.admin, `${tag}-stale`, { ...base, name: `${tag} Stale` });
    const loaded = (await tax.getHub(id))!;
    await tax.updateHub(U.admin, id, loaded.updatedAt, { ...base, name: `${tag} Stale 2` });
    assert.equal(await refusal(tax.updateHub(U.admin, id, loaded.updatedAt, { ...base, name: `${tag} Stale 3` })), "taxonomy_changed");
    assert.equal(await refusal(tax.deleteHub(U.admin, id, loaded.updatedAt)), "taxonomy_changed");
    assert.equal((await hubRow(id)).name, `${tag} Stale 2`);
    assert.equal((await audit("hub.update", id)).length, 1);
  });

  it("two edits made from the same page: one wins, the other is refused", async () => {
    const id = await tax.createHub(U.admin, `${tag}-race`, { ...base, name: `${tag} Race` });
    const loaded = (await tax.getHub(id))!;
    const results = await Promise.all(
      ["A", "B"].map((n) => refusal(tax.updateHub(U.admin, id, loaded.updatedAt, { ...base, name: `${tag} Race ${n}` }))),
    );
    assert.deepEqual(results.sort(), ["", "taxonomy_changed"]);
  });

  it("shows the database's own refusals as plain keys", async () => {
    await tax.createHub(U.admin, `${tag}-dup`, { ...base, name: `${tag} Dup` });
    assert.equal(await refusal(tax.createHub(U.admin, `${tag}-dup2`, { ...base, name: `${tag} DUP` })), "hub_name_taken", "names differing by case");
    assert.equal(await refusal(tax.createHub(U.admin, `${tag}-dup`, { ...base, name: `${tag} Other` })), "hub_slug_taken");
    assert.equal(await refusal(tax.createHub(U.admin, `${tag}-n1`, { ...base, name: "x".repeat(61) })), "hub_name_length");
    assert.equal(await refusal(tax.createHub(U.admin, `${tag}-n2`, { ...base, name: " padded " })), "hub_name_length");
    assert.equal(await refusal(tax.createHub(U.admin, `${tag}-n3`, { ...base, name: `${tag} D`, description: "x".repeat(301) })), "hub_description_length");
    assert.equal(await refusal(tax.createHub(U.admin, `${tag}-n4`, { ...base, name: `${tag} S`, sortOrder: 10_000 })), "hub_sort_order_range");
    assert.equal(await refusal(tax.createHub(U.admin, `${tag}-n5`, { ...base, name: `${tag} I`, imageKey: "../x.png" })), "hub_image_bad");
    assert.equal(await refusal(tax.createHub(U.admin, "Bad Slug", { ...base, name: `${tag} B` })), "hub_slug_bad");
    assert.equal(await refusal(tax.createHub(U.admin, "a".repeat(61), { ...base, name: `${tag} L` })), "hub_slug_bad");
  });

  it("the slug cannot be changed, even by the database owner", async () => {
    const id = await tax.createHub(U.admin, `${tag}-fixed`, { ...base, name: `${tag} Fixed` });
    await assert.rejects(pool.query(`UPDATE "hub" SET "slug" = 'other' WHERE "id" = $1`, [id]), (e) => taxonomyErrorKey(e) === "slug_fixed");
  });

  it("deletes an unused hub, audited, and refuses a used one", async () => {
    const free = await tax.createHub(U.admin, `${tag}-free`, { ...base, name: `${tag} Free` });
    await tax.deleteHub(U.admin, free, (await tax.getHub(free))!.updatedAt);
    assert.equal(await hubRow(free), undefined);
    assert.equal((await audit("hub.delete", free))[0].data.before.slug, `${tag}-free`);

    const used = await tax.createHub(U.admin, `${tag}-used`, { ...base, name: `${tag} Used` });
    await useIt(used, [], true);
    const view = (await tax.getHub(used))!;
    assert.equal(view.revisions, 1);
    assert.equal(view.publishedPrompts, 1);
    assert.equal(await refusal(tax.deleteHub(U.admin, used, view.updatedAt)), "hub_in_use");
    assert.ok(await hubRow(used), "still there");
    assert.equal((await audit("hub.delete", used)).length, 0, "no audit for a refused delete");
  });

  it("an unknown hub is reported as not found", async () => {
    const missing = "0197f1a0-0000-7000-8000-00000000dead";
    assert.equal(await refusal(tax.updateHub(U.admin, missing, new Date(), base)), "taxonomy_not_found");
    assert.equal(await refusal(tax.deleteHub(U.admin, missing, new Date())), "taxonomy_not_found");
  });
});

describe("tags", () => {
  it("lists with use counts, filters, and pages", async () => {
    const used = await newTag(`${tag} Used`, "ai_tool");
    const free = await newTag(`${tag} Free`);
    await useIt(null, [used], true);
    const all = await tax.listTags({ q: tag, unused: false, kind: null, after: null });
    const usedRow = all.rows.find((t) => t.tagId === used)!;
    assert.equal(usedRow.revisions, 1);
    assert.equal(usedRow.publishedPrompts, 1);
    assert.deepEqual((await tax.listTags({ q: tag, unused: true, kind: null, after: null })).rows.map((t) => t.tagId), [free]);
    assert.deepEqual((await tax.listTags({ q: tag, unused: false, kind: "ai_tool", after: null })).rows.map((t) => t.tagId), [used]);
    const second = await tax.listTags({ q: tag, unused: false, kind: null, after: { name: `${tag} Free`, id: free } });
    assert.deepEqual(second.rows.map((t) => t.tagId), [used], "after the first by name");
    assert.equal((await tax.listTags({ q: "100%_", unused: false, kind: null, after: null })).rows.length, 0, "wildcards are plain text");
  });

  it("renames keeping the slug and the kind, audited", async () => {
    const id = await newTag(`${tag} javascript`, "ai_tool");
    await tax.renameTag(U.admin, id, `${tag} JavaScript`, `${tag} javascript`);
    const row = await tagRow(id);
    assert.equal(row.name, `${tag} JavaScript`);
    assert.equal(row.kind, "ai_tool");
    const [entry] = await audit("tag.rename", id);
    assert.equal(entry.data.before, `${tag} javascript`);
    assert.equal(entry.data.after, `${tag} JavaScript`);
  });

  it("refuses a stale rename and a stale delete", async () => {
    const id = await newTag(`${tag} stale`);
    await tax.renameTag(U.admin, id, `${tag} Stale`, `${tag} stale`);
    assert.equal(await refusal(tax.renameTag(U.admin, id, `${tag} STALE`, `${tag} stale`)), "taxonomy_changed");
    assert.equal(await refusal(tax.deleteTag(U.admin, id, `${tag} stale`)), "taxonomy_changed");
    assert.equal((await tagRow(id)).name, `${tag} Stale`);
  });

  it("refuses a name over 40 characters and a slug change at the database", async () => {
    const id = await newTag(`${tag} long`);
    assert.equal(await refusal(tax.renameTag(U.admin, id, "x".repeat(41), `${tag} long`)), "tag_name_length");
    await assert.rejects(pool.query(`UPDATE "tag" SET "slug" = 'other' WHERE "id" = $1`, [id]), (e) => taxonomyErrorKey(e) === "slug_fixed");
  });

  it("deletes an unused tag, audited, and refuses a used one", async () => {
    const free = await newTag(`${tag} gone`);
    await tax.deleteTag(U.admin, free, `${tag} gone`);
    assert.equal(await tagRow(free), undefined);
    assert.equal((await audit("tag.delete", free))[0].data.before.name, `${tag} gone`);

    const used = await newTag(`${tag} kept`);
    await useIt(null, [used]);
    assert.equal(await refusal(tax.deleteTag(U.admin, used, `${tag} kept`)), "tag_in_use");
    assert.ok(await tagRow(used));
    assert.equal((await audit("tag.delete", used)).length, 0);
  });

  it("an unknown tag is reported as not found", async () => {
    const missing = "0197f1a0-0000-7000-8000-00000000dead";
    assert.equal(await refusal(tax.renameTag(U.admin, missing, "x", "x")), "taxonomy_not_found");
    assert.equal(await refusal(tax.deleteTag(U.admin, missing, "x")), "taxonomy_not_found");
  });
});

describe("only an unbanned admin or superadmin may change anything", () => {
  it("refuses a reviewer, a member, a banned admin and an unknown actor, on every function", async () => {
    const hub = await tax.createHub(U.admin, `${tag}-guard`, { ...base, name: `${tag} Guard` });
    const loaded = (await tax.getHub(hub))!;
    const t = await newTag(`${tag} guard`);
    for (const actor of [U.reviewer, U.plain, U.banned, `${tag}-nobody`]) {
      const outcomes = [
        await refusal(tax.createHub(actor, `${tag}-g-${actor.slice(-4)}`, { ...base, name: `${tag} G ${actor.slice(-4)}` })),
        await refusal(tax.updateHub(actor, hub, loaded.updatedAt, { ...base, name: "Hacked" })),
        await refusal(tax.deleteHub(actor, hub, loaded.updatedAt)),
        await refusal(tax.renameTag(actor, t, `${tag} GUARD`, `${tag} guard`)),
        await refusal(tax.deleteTag(actor, t, `${tag} guard`)),
      ];
      for (const outcome of outcomes) assert.ok(outcome !== "", `${actor} was allowed`);
    }
    assert.equal((await hubRow(hub)).name, `${tag} Guard`);
    assert.equal((await tagRow(t)).name, `${tag} guard`);
  });
});

describe("the hidden hub reaches the app and search", () => {
  it("hiding a hub flips is_active, so the app's active-hub list drops it", async () => {
    const id = await tax.createHub(U.admin, `${tag}-hide`, { ...base, name: `${tag} Hide` });
    const active = async () => (await pool.query(`SELECT 1 FROM "hub" WHERE "is_active" AND "id" = $1`, [id])).rowCount;
    assert.equal(await active(), 1);
    await tax.updateHub(U.admin, id, (await tax.getHub(id))!.updatedAt, { ...base, name: `${tag} Hide`, active: false });
    assert.equal(await active(), 0);
  });
});

describe("members' hub requests", () => {
  const reason = "Recipe planning prompts do not fit any hub today.";
  // A member can have three requests waiting, so each test starts from none of this run's.
  beforeEach(async () => {
    await pool.query(`DELETE FROM "hub_request" WHERE "requester_id" LIKE $1`, [`${tag}%`]);
  });
  const addRequest = async (name: string, requester = U.plain) =>
    (await pool.query(
      `INSERT INTO "hub_request" ("id", "requester_id", "name", "name_key", "reason", "updated_at") VALUES (uuidv7(), $1, $2, 'x', $3, now()) RETURNING "id"`,
      [requester, name, reason],
    )).rows[0].id as string;
  // Read each fixture by its id from the queue view: the page's list is capped at 50 waiting requests,
  // so a test branch with many older requests must not hide the rows these tests create.
  const queueRow = async (id: string) => {
    const r = (await pool.query(`SELECT * FROM "admin_hub_request_queue" WHERE "request_id" = $1`, [id])).rows[0];
    return r && { requestId: r.request_id as string, status: r.status as string, reason: r.reason as string, updatedAt: r.updated_at as Date, resolutionNote: r.resolution_note as string | null, sameNameOpen: r.same_name_open as number, hubExists: r.hub_exists as boolean };
  };

  it("lists a waiting request with how many members asked for the same name", async () => {
    const one = await addRequest(`${tag} Cooking`);
    await addRequest(`${tag} cooking`, U.reviewer);
    const row = (await queueRow(one))!;
    assert.equal(row.status, "open");
    assert.equal(row.sameNameOpen, 2);
    assert.equal(row.hubExists, false);
    assert.equal(row.reason, reason);
  });

  it("accepts a request, audited, and it leaves the waiting list", async () => {
    const id = await addRequest(`${tag} Accept me`);
    const row = (await queueRow(id))!;
    await tax.resolveHubRequest(U.admin, id, "accepted", "", row.updatedAt);
    const after = (await queueRow(id))!;
    assert.equal(after.status, "accepted");
    assert.equal(after.resolutionNote, null);
    assert.equal((await pool.query(`SELECT 1 FROM "admin_hub_request_queue" WHERE "request_id" = $1 AND "status" = 'open'`, [id])).rowCount, 0);
    const entries = await audit("hub_request.resolve", id);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].actor_id, U.admin);
    assert.equal(entries[0].data.status, "accepted");
  });

  it("needs a note to decline, and keeps it for the member", async () => {
    const id = await addRequest(`${tag} Decline me`);
    const row = (await queueRow(id))!;
    assert.equal(await refusal(tax.resolveHubRequest(U.admin, id, "declined", "  ", row.updatedAt)), "hub_request_note_needed");
    await tax.resolveHubRequest(U.admin, id, "declined", "Too narrow for a hub of its own.", row.updatedAt);
    const after = (await queueRow(id))!;
    assert.equal(after.status, "declined");
    assert.equal(after.resolutionNote, "Too narrow for a hub of its own.");
  });

  it("refuses a stale decision and a second decision", async () => {
    const id = await addRequest(`${tag} Stale`);
    const row = (await queueRow(id))!;
    await tax.resolveHubRequest(U.admin, id, "accepted", "", row.updatedAt);
    assert.equal(await refusal(tax.resolveHubRequest(U.superadmin, id, "declined", "later", row.updatedAt)), "hub_request_changed");
    assert.equal((await queueRow(id))!.status, "accepted");
  });

  it("only an admin or the superadmin may decide: a reviewer, member, banned admin and stranger are refused", async () => {
    const id = await addRequest(`${tag} Guarded`);
    const row = (await queueRow(id))!;
    for (const actor of [U.reviewer, U.plain, U.banned, `${tag}-nobody`]) {
      const outcome = await refusal(tax.resolveHubRequest(actor, id, "accepted", "", row.updatedAt));
      assert.ok(outcome !== "", `${actor} was allowed`);
    }
    assert.equal((await queueRow(id))!.status, "open");
  });

  it("lists waiting requests oldest first with the true waiting total, and decided ones newest first", async () => {
    const id = await addRequest(`${tag} Listed`);
    const list = await tax.listHubRequests();
    assert.ok(list.openTotal >= list.open.length);
    assert.ok(list.open.length <= tax.HUB_REQUEST_PAGE_SIZE);
    const times = list.open.map((item) => item.createdAt.getTime());
    assert.deepEqual(times, [...times].sort((a, b) => a - b));
    assert.ok(list.decided.every((item) => item.status !== "open"));
    const row = (await queueRow(id))!;
    await tax.resolveHubRequest(U.admin, id, "accepted", "", row.updatedAt);
    assert.equal((await tax.listHubRequests()).decided[0]!.requestId, id);
  });

  it("matches an existing hub whose name has extra inner spaces", async () => {
    const id = await addRequest(`${tag} Home   Cooking`);
    await tax.createHub(U.admin, `${tag}-home-cooking`, { ...base, name: `${tag} Home  Cooking` });
    assert.equal((await queueRow(id))!.hubExists, true);
  });

  it("shows that a hub of the same name now exists", async () => {
    const id = await addRequest(`${tag} Already added`);
    await tax.createHub(U.admin, `${tag}-already-added`, { ...base, name: `${tag} ALREADY ADDED` });
    assert.equal((await queueRow(id))!.hubExists, true);
  });
});
