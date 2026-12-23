// Publishing workflow (issue 11) against a migrated database: use a test
// branch, never production. Creates throwaway users and prompts and removes
// everything it made when it finishes.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ quiet: true });
process.env.SHOW_SAMPLE_CONTENT = "false";

const { db } = await import("@/lib/db");
const { createDraft, getOwnDraft, updateDraft } = await import("@/lib/server/drafts");
const { listLibrary } = await import("@/lib/server/library");
const {
  archivePrompt,
  discardUpdate,
  restorePrompt,
  startUpdate,
  submitForReview,
  withdrawSubmission,
} = await import("@/lib/server/publishing");
const { starPrompt } = await import("@/lib/server/stars");
const { addToWindow } = await import("@/lib/server/rate-limit");
const { SUBMIT_LIMITS } = await import("@/lib/publishing/rules");
const { setTestSetting } = await import("../support/settings");
const { parseDraft } = await import("@/lib/drafts/validation");

const run = randomBytes(4).toString("hex");
const prefix = `zz-pub-${run}`;
const owner = `${prefix}-owner`;
const staff = `${prefix}-staff`;
const plain = `${prefix}-plain`;
const reviewer = `${prefix}-reviewer`;
const superadmin = `${prefix}-super`;
const selfRoles = ["reviewer", "admin", "superadmin"] as const;
const selfIds = selfRoles.map((role) => `${prefix}-self-${role}`);
const userIds = [owner, staff, plain, reviewer, superadmin, ...selfIds];

const values = (input: Record<string, unknown>) => {
  const result = parseDraft({ title: `Publishing ${run}`, ...input });
  assert.ok(result.ok, JSON.stringify(!result.ok && result.errors));
  return result.values;
};
const complete = { summary: "Plans a week of meals", body: "Plan meals for {people} people.", hub: "students" };

/** The HTTP status a call fails with, or 0 when it succeeds. */
const status = (promise: Promise<unknown>) =>
  promise.then(() => 0, (error: { status?: number }) => error.status ?? -1);
/** The database error text a call fails with, or "" when it succeeds. */
const dbError = (promise: Promise<unknown>) =>
  promise.then(() => "", (error: Error) => error.message);

const approve = (revisionId: string, reviewer = staff, note: string | null = null) =>
  db.$queryRaw`SELECT "prompy_review_approve"(${revisionId}::uuid, ${reviewer}, ${note})`;
const requestChanges = (revisionId: string, note: string | null, reviewer = staff) =>
  db.$queryRaw`SELECT "prompy_review_request_changes"(${revisionId}::uuid, ${reviewer}, ${note}, ${"internal only"})`;
const reject = (revisionId: string, note: string, reviewer = staff) =>
  db.$queryRaw`SELECT "prompy_review_reject"(${revisionId}::uuid, ${reviewer}, ${note}, NULL)`;

const promptRow = (id: string) => db.prompt.findUniqueOrThrow({ where: { id } });
const openRevision = async (id: string) => (await getOwnDraft(owner, id)).workflow.revisionId;
const libraryItem = async (id: string) => {
  for (const scope of ["private", "drafts", "published"] as const) {
    const found = (await listLibrary(owner, scope, 100, null)).items.find((item) => item.id === id);
    if (found) return found;
  }
  throw new Error(`${id} is in no list`);
};

/** A complete draft, submitted and approved: a live prompt. */
async function livePrompt(title: string) {
  const made = await createDraft(owner, values({ title, ...complete }));
  const revisionId = made.workflow.revisionId;
  assert.deepEqual(await submitForReview(owner, made.id, revisionId), { ok: true });
  await approve(revisionId);
  return { id: made.id, revisionId };
}

let restorePaid: () => Promise<void> = async () => {};
before(async () => {
  // These tests are about other rules; the paid-listing limit has its own (paid-eligibility.test.ts).
  restorePaid = await setTestSetting(db, "paid_min_prompts", 0);
  for (const id of userIds) {
    await db.user.create({
      data: { id, name: id, email: `${id}@publishing-test.invalid`, emailVerified: true, role: id === staff ? "admin" : id === reviewer ? "reviewer" : id === superadmin ? "superadmin" : (selfRoles.find((role) => id.endsWith(`-self-${role}`)) ?? "user") },
    });
  }
});

after(async () => {
  await restorePaid();
  await db.apiRateLimit.deleteMany({ where: { key: { in: userIds.map((id) => `submit:${id}`) } } });
  const prompts = await db.prompt.findMany({ where: { ownerId: { in: userIds } }, select: { id: true } });
  await db.prompt.deleteMany({ where: { id: { in: prompts.map((p) => p.id) } } });
  await db.user.deleteMany({ where: { id: { in: userIds } } });
  await db.$disconnect();
});


describe("submitting and withdrawing", () => {
  it("refuses an incomplete draft and lists what is missing", async () => {
    const made = await createDraft(owner, values({ access: "paid", price: "99" }));
    assert.deepEqual(made.workflow.missing, ["summary", "body", "hub", "preview"]);
    assert.deepEqual(await submitForReview(owner, made.id, made.workflow.revisionId), {
      ok: false,
      missing: ["summary", "body", "hub", "preview"],
    });
    assert.equal((await promptRow(made.id)).status, "draft");
  });

  it("submits, locks the editor, and withdraws back to a ready draft", async () => {
    const made = await createDraft(owner, values(complete));
    const revisionId = made.workflow.revisionId;
    assert.deepEqual(await submitForReview(owner, made.id, revisionId), { ok: true });
    // Repeating is a no-op.
    assert.deepEqual(await submitForReview(owner, made.id, revisionId), { ok: true });
    const row = await promptRow(made.id);
    assert.equal(row.status, "submitted");
    assert.equal(row.visibility, "public");
    assert.equal((await getOwnDraft(owner, made.id)).workflow.revisionState, "submitted");
    assert.equal(await status(updateDraft(owner, made.id, values(complete))), 409);
    const item = await libraryItem(made.id);
    assert.equal(item.stage, "in_review");
    assert.equal(item.editable, false);

    await withdrawSubmission(owner, made.id, revisionId);
    assert.equal((await promptRow(made.id)).status, "draft");
    assert.equal((await libraryItem(made.id)).stage, "ready");
    await updateDraft(owner, made.id, values({ ...complete, title: `Edited ${run}` }));
  });

  it("refuses a stale version id and someone else's prompt", async () => {
    const made = await createDraft(owner, values(complete));
    assert.equal(await status(submitForReview(owner, made.id, "00000000-0000-7000-8000-000000000000")), 409);
    assert.equal(await status(submitForReview(plain, made.id, made.workflow.revisionId)), 404);
    assert.equal(await status(withdrawSubmission(plain, made.id, made.workflow.revisionId)), 404);
    assert.equal(await status(startUpdate(plain, made.id)), 404);
    assert.equal(await status(archivePrompt(plain, made.id)), 404);
  });
});

describe("submission limits", () => {
  it("refuses a submission past the daily limit, without changing anything", async () => {
    const made = await createDraft(plain, values(complete));
    await addToWindow(`submit:${plain}`, 86400, SUBMIT_LIMITS.perDay);
    try {
      assert.equal(await status(submitForReview(plain, made.id, made.workflow.revisionId)), 429);
      assert.equal((await promptRow(made.id)).status, "draft");
    } finally {
      await db.apiRateLimit.deleteMany({ where: { key: `submit:${plain}` } });
    }
  });

  it("counts a submission once, and a retry past the limit is still a no-op", async () => {
    const made = await createDraft(plain, values(complete));
    await addToWindow(`submit:${plain}`, 86400, SUBMIT_LIMITS.perDay - 1);
    try {
      assert.deepEqual(await submitForReview(plain, made.id, made.workflow.revisionId), { ok: true });
      const [row] = await db.apiRateLimit.findMany({ where: { key: `submit:${plain}` } });
      assert.equal(row?.count, SUBMIT_LIMITS.perDay);
      // Retrying the same version at the limit answers ok and counts nothing.
      assert.deepEqual(await submitForReview(plain, made.id, made.workflow.revisionId), { ok: true });
      const [after] = await db.apiRateLimit.findMany({ where: { key: `submit:${plain}` } });
      assert.equal(after?.count, SUBMIT_LIMITS.perDay);
      await withdrawSubmission(plain, made.id, made.workflow.revisionId);
    } finally {
      await db.apiRateLimit.deleteMany({ where: { key: `submit:${plain}` } });
    }
  });
});

describe("the database refuses moves outside the workflow", () => {
  it("refuses publishing, approving or reviving without review", async () => {
    const made = await createDraft(owner, values(complete));
    const revisionId = made.workflow.revisionId;
    assert.match(await dbError(db.$executeRaw`UPDATE "prompt" SET "status" = 'published' WHERE "id" = ${made.id}::uuid`), /prompy_status_not_allowed/);
    assert.match(
      await dbError(db.$executeRaw`UPDATE "prompt_revision" SET "state" = 'approved' WHERE "id" = ${revisionId}::uuid`),
      /prompy_state_not_allowed/,
    );
    await submitForReview(owner, made.id, revisionId);
    // A submitted prompt still cannot be approved by a plain update.
    assert.match(await dbError(db.$executeRaw`UPDATE "prompt" SET "status" = 'published' WHERE "id" = ${made.id}::uuid`), /prompy_status_not_allowed/);
    assert.match(
      await dbError(db.$executeRaw`INSERT INTO "prompt" ("id", "slug", "owner_id", "status", "visibility", "updated_at") VALUES (uuidv7(), ${`${prefix}-direct`}, ${owner}, 'submitted', 'public', now())`),
      /prompy_status_not_allowed/,
    );
    await withdrawSubmission(owner, made.id, revisionId);
  });

  it("keeps one open version per prompt", async () => {
    const made = await createDraft(owner, values(complete));
    assert.match(
      await dbError(db.promptRevision.create({ data: { promptId: made.id, version: 2, authorId: owner, title: "Second" } })),
      /Unique constraint|prompt_revision_one_open_idx/,
    );
  });
});

describe("review functions for the admin website", () => {
  it("require a note to send back or reject, and an admin who is not the owner", async () => {
    const made = await createDraft(owner, values(complete));
    const revisionId = made.workflow.revisionId;
    await submitForReview(owner, made.id, revisionId);
    assert.match(await dbError(requestChanges(revisionId, "  ")), /prompy_review_note_required/);
    assert.match(await dbError(approve(revisionId, plain)), /prompy_review_not_staff/);
    await db.user.update({ where: { id: owner }, data: { role: "reviewer" } });
    try {
      assert.match(await dbError(approve(revisionId, owner)), /prompy_review_self/);
    } finally {
      await db.user.update({ where: { id: owner }, data: { role: "user" } });
    }
    // Nothing above changed anything.
    assert.equal((await promptRow(made.id)).status, "submitted");
    assert.equal(await db.reviewDecision.count({ where: { revisionId } }), 0);
    await withdrawSubmission(owner, made.id, revisionId);
  });

  it("sends back with a note the owner sees, then publishes on resubmission", async () => {
    const made = await createDraft(owner, values({ ...complete, title: `Reviewed ${run}` }));
    const revisionId = made.workflow.revisionId;
    await submitForReview(owner, made.id, revisionId);
    await requestChanges(revisionId, "Add an example output.");
    assert.equal((await promptRow(made.id)).status, "changes_requested");
    const item = await libraryItem(made.id);
    assert.equal(item.stage, "changes_requested");
    assert.equal(item.note?.text, "Add an example output.");
    assert.equal(item.editable, true);
    const draft = await getOwnDraft(owner, made.id);
    assert.equal(draft.workflow.note?.text, "Add an example output.");
    // The internal note never reaches the owner.
    assert.doesNotMatch(JSON.stringify([item, draft]), /internal only/);

    await updateDraft(owner, made.id, values({ ...complete, title: `Reviewed ${run}`, exampleOutput: "Monday: soup." }));
    assert.deepEqual(await submitForReview(owner, made.id, revisionId), { ok: true });
    assert.equal(await dbError(approve(revisionId)), "");
    const row = await promptRow(made.id);
    assert.equal(row.status, "published");
    assert.equal(row.publishedRevisionId, revisionId);
    assert.ok(row.publishedAt);
    // Approving again is refused as stale.
    assert.match(await dbError(approve(revisionId)), /prompy_review_stale/);
    assert.equal(await db.reviewDecision.count({ where: { revisionId } }), 2);
    assert.equal(await db.auditLog.count({ where: { targetId: revisionId, action: { startsWith: "review." } } }), 2);
    const indexed = await db.searchDocument.findUnique({ where: { promptId: made.id }, select: { title: true } });
    assert.equal(indexed?.title, `Reviewed ${run}`);
  });

  it("rejects a first version for good", async () => {
    const made = await createDraft(owner, values(complete));
    const revisionId = made.workflow.revisionId;
    await submitForReview(owner, made.id, revisionId);
    await reject(revisionId, "Copied from another site.");
    assert.equal((await promptRow(made.id)).status, "rejected");
    const item = await libraryItem(made.id);
    assert.equal(item.stage, "not_approved");
    assert.equal(item.note?.decision, "reject");
    assert.equal(item.deletable, true);
    assert.equal(await status(submitForReview(owner, made.id, revisionId)), 409);
    assert.match(
      await dbError(db.$executeRaw`UPDATE "prompt_revision" SET "state" = 'submitted' WHERE "id" = ${revisionId}::uuid`),
      /prompy_state_not_allowed/,
    );
  });

  it("lets only one of approve and withdraw win when they race", async () => {
    for (let i = 0; i < 3; i += 1) {
      const made = await createDraft(owner, values(complete));
      const revisionId = made.workflow.revisionId;
      await submitForReview(owner, made.id, revisionId);
      const [approved, withdrawn] = await Promise.allSettled([approve(revisionId), withdrawSubmission(owner, made.id, revisionId)]);
      const row = await promptRow(made.id);
      if (approved.status === "fulfilled") {
        assert.equal(withdrawn.status, "rejected");
        assert.equal(row.status, "published");
      } else {
        assert.equal(withdrawn.status, "fulfilled");
        assert.match(String(approved.reason), /prompy_review_stale/);
        assert.equal(row.status, "draft");
      }
    }
  });
});

describe("updating a published prompt", () => {
  it("keeps the live version listed until the update is approved", async () => {
    const live = await livePrompt(`Live ${run}`);
    const before = await promptRow(live.id);
    const [first, second] = await Promise.all([startUpdate(owner, live.id), startUpdate(owner, live.id).catch(() => "")]);
    assert.ok(first);
    assert.ok(second === "" || second === first);
    assert.equal(await startUpdate(owner, live.id), first);
    const copy = await getOwnDraft(owner, live.id);
    assert.equal(copy.workflow.isUpdate, true);
    assert.equal(copy.fields.body, complete.body);

    // A new title and a price wait on the update; the live prompt is unchanged.
    await updateDraft(owner, live.id, values({ ...complete, title: `Live v2 ${run}`, access: "paid", price: "49", preview: "A weekly plan." }));
    let row = await promptRow(live.id);
    assert.equal(row.access, "free");
    assert.equal(row.publishedRevisionId, live.revisionId);
    assert.equal((await libraryItem(live.id)).update, "editing");

    assert.deepEqual(await submitForReview(owner, live.id, first), { ok: true });
    assert.equal((await promptRow(live.id)).status, "published");
    await requestChanges(first, "Explain the price.");
    assert.equal((await promptRow(live.id)).status, "published");
    assert.equal((await libraryItem(live.id)).update, "changes_requested");
    assert.deepEqual(await submitForReview(owner, live.id, first), { ok: true });
    await approve(first);

    row = await promptRow(live.id);
    assert.equal(row.publishedRevisionId, first);
    assert.equal(row.access, "paid");
    assert.equal(row.priceMinor, 4900);
    // The first publish date stays, so updates do not jump the "newest" list.
    assert.equal(row.publishedAt?.toISOString(), before.publishedAt?.toISOString());
    const old = await db.promptRevision.findUniqueOrThrow({ where: { id: live.revisionId } });
    assert.equal(old.state, "superseded");
    const indexed = await db.searchDocument.findUnique({ where: { promptId: live.id }, select: { title: true } });
    assert.equal(indexed?.title, `Live v2 ${run}`);
  });

  it("keeps other examples when an update is saved, and refuses a stale version", async () => {
    const live = await livePrompt(`Examples ${run}`);
    const update = await startUpdate(owner, live.id);
    await updateDraft(owner, live.id, values({ ...complete, exampleOutput: "First." }), update);
    await db.example.create({ data: { revisionId: update, position: 5, output: "Second example." } });
    await updateDraft(owner, live.id, values({ ...complete, title: `Examples v2 ${run}`, exampleOutput: "Edited." }), update);
    const examples = await db.example.findMany({ where: { revisionId: update }, orderBy: { position: "asc" } });
    assert.deepEqual(examples.map((e) => e.output), ["Edited.", "Second example."]);
    // A save aimed at a version that is no longer the open one is refused.
    await discardUpdate(owner, live.id, update);
    const next = await startUpdate(owner, live.id);
    assert.equal(await status(updateDraft(owner, live.id, values(complete), update)), 409);
    await updateDraft(owner, live.id, values(complete), next);
  });

  it("publishes reviewed media to the output panel and discovery thumbnail", async () => {
    const live = await livePrompt(`Output screenshot ${run}`);
    const update = await startUpdate(owner, live.id);
    const image = "https://images.example/actual-output.webp";
    const url = "https://example.com/output-demo";
    await updateDraft(owner, live.id, values({
      ...complete,
      exampleImageUrl: image,
      exampleUrl: url,
      exampleKind: "image",
      exampleOutput: "Source-provided output screenshot",
    }), update);
    assert.notEqual((await promptRow(live.id)).publishedRevisionId, update, "an unreviewed screenshot stays off the live revision");
    assert.deepEqual(await submitForReview(owner, live.id, update), { ok: true });
    await approve(update);
    const { listPublicCardsByIds } = await import("@/lib/server/discovery");
    const { getPromptDetail } = await import("@/lib/server/prompt-detail");
    const [card] = await listPublicCardsByIds([live.id]);
    assert.equal(card?.outputImage, image);
    const detail = await getPromptDetail((await promptRow(live.id)).slug, owner);
    const example = detail?.versions[0]?.examples[0];
    assert.equal(example?.imageUrl, image);
    assert.equal(example?.visitUrl, url);
    assert.equal(example?.kind, "image");
    const next = await startUpdate(owner, live.id);
    const copied = await getOwnDraft(owner, live.id);
    assert.equal(copied.fields.exampleImageUrl, image);
    assert.equal(copied.fields.exampleUrl, url);
    assert.equal(copied.fields.exampleKind, "image");
    await discardUpdate(owner, live.id, next);
  });

  it("keeps the live version when an update is rejected or discarded", async () => {
    const live = await livePrompt(`Kept ${run}`);
    const update = await startUpdate(owner, live.id);
    await submitForReview(owner, live.id, update);
    await reject(update, "No change in quality.");
    let row = await promptRow(live.id);
    assert.equal(row.status, "published");
    assert.equal(row.publishedRevisionId, live.revisionId);
    const item = await libraryItem(live.id);
    assert.equal(item.update, "rejected");
    assert.equal(item.note?.text, "No change in quality.");

    const next = await startUpdate(owner, live.id);
    assert.notEqual(next, update);
    await submitForReview(owner, live.id, next);
    assert.equal(await status(discardUpdate(owner, live.id, next)), 409);
    await withdrawSubmission(owner, live.id, next);
    await discardUpdate(owner, live.id, next);
    row = await promptRow(live.id);
    assert.equal(row.publishedRevisionId, live.revisionId);
    assert.equal((await libraryItem(live.id)).openRevisionId, null);
  });
});

describe("archiving and takedowns", () => {
  it("lets the owner archive and restore, keeping stars", async () => {
    const live = await livePrompt(`Archived ${run}`);
    await starPrompt(plain, live.id);
    await archivePrompt(owner, live.id);
    assert.equal((await promptRow(live.id)).status, "archived");
    assert.equal(await db.searchDocument.count({ where: { promptId: live.id } }), 0);
    assert.equal(await status(starPrompt(staff, live.id)), 404);
    await restorePrompt(owner, live.id);
    const row = await promptRow(live.id);
    assert.equal(row.status, "published");
    assert.equal(row.starCount, 1);
  });

  it("keeps a staff takedown until staff restore it", async () => {
    const live = await livePrompt(`Taken ${run}`);
    assert.match(
      await dbError(db.$executeRaw`SELECT "prompy_moderation_archive"(${live.id}::uuid, ${staff}, ${""})`),
      /prompy_review_note_required/,
    );
    await db.$executeRaw`SELECT "prompy_moderation_archive"(${live.id}::uuid, ${staff}, ${"Misleading title."})`;
    const item = await libraryItem(live.id);
    assert.equal(item.archivedByStaff, true);
    assert.equal(item.archiveReason, "Misleading title.");
    assert.equal(await status(restorePrompt(owner, live.id)), 409);
    assert.equal(item.editable, false);
    assert.equal(await status(startUpdate(owner, live.id)), 409);
    // Not even a direct update gets around it.
    assert.match(
      await dbError(db.$executeRaw`UPDATE "prompt" SET "status" = 'published', "archived_by_staff" = false, "archive_reason" = NULL WHERE "id" = ${live.id}::uuid`),
      /prompy_status_not_allowed/,
    );
    await db.$executeRaw`SELECT "prompy_moderation_restore"(${live.id}::uuid, ${staff})`;
    const row = await promptRow(live.id);
    assert.equal(row.status, "published");
    assert.equal(row.archivedByStaff, false);
    assert.equal(row.archiveReason, null);
  });

  it("lets a reviewer review and take down, but only an admin or superadmin restore", async () => {
    const reviewed = await createDraft(owner, values({ ...complete, title: `Reviewer ${run}` }));
    await submitForReview(owner, reviewed.id, reviewed.workflow.revisionId);
    await approve(reviewed.workflow.revisionId, reviewer);
    assert.equal((await promptRow(reviewed.id)).status, "published");

    await db.$executeRaw`SELECT "prompy_moderation_archive"(${reviewed.id}::uuid, ${reviewer}, ${"Spam."})`;
    assert.equal((await promptRow(reviewed.id)).archivedByStaff, true);
    assert.match(
      await dbError(db.$executeRaw`SELECT "prompy_moderation_restore"(${reviewed.id}::uuid, ${reviewer})`),
      /prompy_admin_not_admin/,
    );
    assert.equal((await promptRow(reviewed.id)).status, "archived", "a reviewer's restore changed nothing");
    assert.match(await dbError(db.$executeRaw`SELECT "prompy_moderation_restore"(${reviewed.id}::uuid, ${plain})`), /prompy_admin_not_admin/);
    await db.$executeRaw`SELECT "prompy_moderation_restore"(${reviewed.id}::uuid, ${superadmin})`;
    assert.equal((await promptRow(reviewed.id)).status, "published");
    const actions = await db.auditLog.findMany({ where: { targetId: reviewed.id }, orderBy: { id: "asc" }, select: { action: true, actorId: true } });
    assert.deepEqual(actions.map((entry) => [entry.action, entry.actorId]).filter(([action]) => String(action).startsWith("moderation")), [
      ["moderation.archive", reviewer],
      ["moderation.restore", superadmin],
    ]);
  });

  it("never lets a reviewer review their own prompt, but lets an admin and the superadmin, with an audit mark", async () => {
    for (const role of selfRoles) {
      const self = `${prefix}-self-${role}`;
      const made = await createDraft(self, values({ ...complete, title: `Own ${role} ${run}` }));
      await submitForReview(self, made.id, made.workflow.revisionId);
      if (role === "reviewer") {
        assert.match(await dbError(approve(made.workflow.revisionId, self)), /prompy_review_self/, role);
        assert.equal((await promptRow(made.id)).status, "submitted");
      } else {
        await approve(made.workflow.revisionId, self);
        assert.equal((await promptRow(made.id)).status, "published", role);
        const entry = await db.auditLog.findFirst({ where: { action: "review.approve", targetId: made.workflow.revisionId } });
        assert.equal((entry?.data as { ownPrompt?: boolean } | null)?.ownPrompt, true, role);
      }
    }
  });
});
