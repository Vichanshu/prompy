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
const { publishForTest } = await import("../support/workflow");
const { filePromptReport, hasOpenReport } = await import("@/lib/server/reports");
const { getPromptDetail } = await import("@/lib/server/prompt-detail");
const { REPORTS_PER_DAY, REPORTS_PER_PROMPT_PER_DAY } = await import("@/lib/reports/validation");

const run = randomBytes(4).toString("hex");
const prefix = `zz-report-${run}`;
const userIds: string[] = [];

/** The HTTP status a call fails with, or 0 when it succeeds. */
const status = (promise: Promise<unknown>) =>
  promise.then(() => 0, (error: { status?: number }) => error.status ?? -1);

async function makeUser(label: string, extra: { banned?: boolean } = {}) {
  const id = `${prefix}-${label}`;
  await db.user.create({
    data: {
      id,
      name: `Report ${label}`,
      email: `${id}@report-test.invalid`,
      emailVerified: true,
      banned: extra.banned ?? false,
    },
  });
  userIds.push(id);
  return id;
}

type PromptOptions = {
  owner: string;
  state?: "published" | "draft" | "private" | "archived" | "staff_archived";
  access?: "free" | "paid";
  seed?: boolean;
};

async function makePrompt({ owner, state = "published", access = "free", seed = false }: PromptOptions) {
  const slug = `${prefix}-${randomBytes(4).toString("hex")}`;
  const prompt = await db.prompt.create({
    data: {
      slug,
      ownerId: owner,
      type: "prompt",
      access,
      priceMinor: access === "paid" ? 9900 : null,
      currency: access === "paid" ? "INR" : null,
      isSeed: seed,
    },
  });
  const revision = await db.promptRevision.create({
    data: {
      promptId: prompt.id,
      version: 1,
      authorId: owner,
      title: `Report test ${slug}`,
      lockedPreview: access === "paid" ? "Public preview text for paid prompt." : null,
      body: { create: { body: "Full prompt body text that is never leaked in reports." } },
    },
  });
  if (state === "draft") return { id: prompt.id, slug, revisionId: revision.id };

  await publishForTest(db, prompt.id, revision.id);
  if (state === "private" || state === "archived") {
    await db.prompt.update({
      where: { id: prompt.id },
      data: { status: "archived", visibility: state === "private" ? "private" : "public" },
    });
  } else if (state === "staff_archived") {
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('prompy.actor', 'staff', true)`;
      await tx.prompt.update({
        where: { id: prompt.id },
        data: { status: "archived", archivedAt: new Date(), archivedByStaff: true, archiveReason: "Test takedown" },
      });
    });
  }
  return { id: prompt.id, slug, revisionId: revision.id };
}

async function grantEntitlement(buyerId: string, prompt: { id: string; revisionId: string }) {
  const order = await db.purchaseOrder.create({
    data: {
      buyerId,
      promptId: prompt.id,
      revisionId: prompt.revisionId,
      amountMinor: 9900,
      currency: "INR",
      status: "created",
      provider: "test",
      feeBps: 0,
      platformFeeMinor: 0,
      creatorEarningsMinor: 9900,
    },
  });
  await db.payment.create({
    data: {
      orderId: order.id,
      provider: "test",
      providerPaymentId: `${prefix}-pay-${randomBytes(4).toString("hex")}`,
      status: "captured",
      amountMinor: 9900,
      currency: "INR",
      capturedAt: new Date(),
    },
  });
  await db.purchaseOrder.update({ where: { id: order.id }, data: { status: "paid", paidAt: new Date() } });
  await db.entitlement.create({
    data: {
      buyerId,
      promptId: prompt.id,
      revisionId: prompt.revisionId,
      orderId: order.id,
      status: "active",
    },
  });
}

let owner = "";
let bannedOwner = "";
let reporter = "";
let buyer = "";
let otherReporter = "";
const prompts: Record<string, { id: string; slug: string; revisionId: string }> = {};
const bulkPrompts: { id: string; slug: string; revisionId: string }[] = [];

before(async () => {
  owner = await makeUser("owner");
  bannedOwner = await makeUser("banned", { banned: true });
  reporter = await makeUser("reporter");
  buyer = await makeUser("buyer");
  otherReporter = await makeUser("other");

  prompts.public = await makePrompt({ owner });
  prompts.draft = await makePrompt({ owner, state: "draft" });
  prompts.private = await makePrompt({ owner, state: "private" });
  prompts.archivedFree = await makePrompt({ owner, state: "archived" });
  prompts.archivedPaid = await makePrompt({ owner, state: "archived", access: "paid" });
  prompts.bannedArchivedPaid = await makePrompt({ owner: bannedOwner, state: "archived", access: "paid" });
  prompts.staffArchived = await makePrompt({ owner, state: "staff_archived" });
  prompts.sample = await makePrompt({ owner, seed: true });
  prompts.banned = await makePrompt({ owner: bannedOwner });

  await grantEntitlement(buyer, prompts.archivedPaid);
  await grantEntitlement(buyer, prompts.bannedArchivedPaid);

  for (let i = 0; i < REPORTS_PER_DAY + 2; i += 1) {
    bulkPrompts.push(await makePrompt({ owner }));
  }
});

beforeEach(async () => {
  await db.report.deleteMany({ where: { prompt: { slug: { startsWith: prefix } } } });
  await db.apiRateLimit.deleteMany({ where: { key: { startsWith: `reports:user:${prefix}` } } });
  await db.apiRateLimit.deleteMany({ where: { key: { startsWith: `reports:prompt:${prefix}` } } });
});

after(async () => {
  await db.report.deleteMany({ where: { prompt: { slug: { startsWith: prefix } } } });
  await db.apiRateLimit.deleteMany({ where: { key: { startsWith: `reports:user:${prefix}` } } });
  await db.apiRateLimit.deleteMany({ where: { key: { startsWith: `reports:prompt:${prefix}` } } });
  await db.entitlement.deleteMany({ where: { prompt: { slug: { startsWith: prefix } } } });
  await db.payment.deleteMany({ where: { order: { prompt: { slug: { startsWith: prefix } } } } });
  await db.purchaseOrder.deleteMany({ where: { prompt: { slug: { startsWith: prefix } } } });
  await db.prompt.deleteMany({ where: { slug: { startsWith: prefix } } });
  await db.user.deleteMany({ where: { id: { in: userIds } } });
  await db.$disconnect();
});

describe("prompt reporting against the database", () => {
  it("files a report, validates revisionId on the server, and updates detail viewer state", async () => {
    const beforeDetail = await getPromptDetail(prompts.public.slug, reporter);
    assert.equal(beforeDetail?.revisionId, prompts.public.revisionId);
    assert.equal(beforeDetail?.viewer.canReport, true);
    assert.equal(beforeDetail?.viewer.hasOpenReport, false);

    // Stale/wrong revisionId is refused with 412 so evidence is never attributed to another version.
    assert.equal(
      await status(
        filePromptReport(reporter, {
          promptId: prompts.public.id,
          revisionId: randomUUID(),
          reason: "misleading",
          details: "Submitted against a revision that is no longer current.",
        }),
      ),
      412,
    );

    // 10 Unicode code points (9 ASCII + 1 astral emoji) passes both JS validation and SQL char_length.
    const filed = await filePromptReport(reporter, {
      promptId: prompts.public.id,
      revisionId: prompts.public.revisionId,
      reason: "misleading",
      details: "abcdefghi😀",
    });
    assert.equal(filed.status, "open");

    const row = await db.report.findUniqueOrThrow({ where: { id: filed.id } });
    assert.equal(row.promptId, prompts.public.id);
    assert.equal(row.revisionId, prompts.public.revisionId);
    assert.equal(row.reporterId, reporter);
    assert.equal(row.reason, "misleading");
    assert.equal(row.status, "open");

    assert.equal(await hasOpenReport(reporter, prompts.public.id), true);
    assert.equal(await hasOpenReport(otherReporter, prompts.public.id), false);

    const afterDetail = await getPromptDetail(prompts.public.slug, reporter);
    assert.equal(afterDetail?.viewer.hasOpenReport, true);

    const ownerDetail = await getPromptDetail(prompts.public.slug, owner);
    assert.equal(ownerDetail?.viewer.canReport, false);
    assert.equal(ownerDetail?.viewer.hasOpenReport, false);
  });

  it("refuses a duplicate open report with 409 without burning quota, even when at daily limit", async () => {
    for (let i = 0; i < REPORTS_PER_DAY; i += 1) {
      await filePromptReport(reporter, {
        promptId: bulkPrompts[i].id,
        revisionId: bulkPrompts[i].revisionId,
        reason: "spam",
        details: `Report number ${i + 1} with enough details for validation.`,
      });
    }

    // Re-reporting an already-open prompt still returns 409 (not 429) and keeps count at 10.
    assert.equal(
      await status(
        filePromptReport(reporter, {
          promptId: bulkPrompts[0].id,
          revisionId: bulkPrompts[0].revisionId,
          reason: "spam",
          details: "Trying to submit a duplicate open report while at quota.",
        }),
      ),
      409,
    );

    const userCounter = await db.apiRateLimit.findUnique({ where: { key: `reports:user:${reporter}` } });
    assert.equal(userCounter?.count, REPORTS_PER_DAY);
  });

  it("allows at most 2 reports for the same prompt in 24 hours regardless of UUID casing", async () => {
    for (let i = 0; i < REPORTS_PER_PROMPT_PER_DAY; i += 1) {
      const filed = await filePromptReport(reporter, {
        promptId: prompts.public.id,
        revisionId: prompts.public.revisionId,
        reason: "broken",
        details: `Attempt ${i + 1}: example output fails with current model.`,
      });
      await db.report.update({
        where: { id: filed.id },
        data: { status: "dismissed", handledAt: new Date(), resolutionNote: "Checked" },
      });
    }

    // Uppercase UUID must share the same canonical counter key and still return 429.
    assert.equal(
      await status(
        filePromptReport(reporter, {
          promptId: prompts.public.id.toUpperCase(),
          revisionId: prompts.public.revisionId.toUpperCase(),
          reason: "broken",
          details: "Third report on the same prompt with uppercase UUID within 24 hours.",
        }),
      ),
      429,
    );
  });

  it("enforces 10 reports per rolling 24 hours from the first report and resets after 24 hours", async () => {
    for (let i = 0; i < REPORTS_PER_DAY; i += 1) {
      await filePromptReport(reporter, {
        promptId: bulkPrompts[i].id,
        revisionId: bulkPrompts[i].revisionId,
        reason: "spam",
        details: `Report number ${i + 1} with enough details for validation.`,
      });
    }

    assert.equal(
      await status(
        filePromptReport(reporter, {
          promptId: bulkPrompts[REPORTS_PER_DAY].id,
          revisionId: bulkPrompts[REPORTS_PER_DAY].revisionId,
          reason: "spam",
          details: "Eleventh report inside the same 24-hour window.",
        }),
      ),
      429,
    );

    // Move the window start to 24 hours + 5 seconds ago: the next report must succeed and reset count to 1.
    await db.$executeRaw`
      UPDATE "api_rate_limit"
         SET "window_start" = CURRENT_TIMESTAMP - INTERVAL '24 hours 5 seconds'
       WHERE "key" = ${`reports:user:${reporter}`}`;

    const afterReset = await filePromptReport(reporter, {
      promptId: bulkPrompts[REPORTS_PER_DAY].id,
      revisionId: bulkPrompts[REPORTS_PER_DAY].revisionId,
      reason: "spam",
      details: "First report after 24 hours have passed since window start.",
    });
    assert.equal(afterReset.status, "open");

    const userCounter = await db.apiRateLimit.findUnique({ where: { key: `reports:user:${reporter}` } });
    assert.equal(userCounter?.count, 1);
  });

  it("refuses self-reporting (403) and non-reportable prompts with the same 404", async () => {
    assert.equal(
      await status(
        filePromptReport(owner, {
          promptId: prompts.public.id,
          revisionId: prompts.public.revisionId,
          reason: "other",
          details: "Owner trying to report their own prompt.",
        }),
      ),
      403,
    );

    for (const target of [
      { id: randomUUID(), revisionId: randomUUID() },
      prompts.draft,
      prompts.private,
      prompts.archivedFree,
      prompts.staffArchived,
      prompts.sample,
      prompts.banned,
      prompts.archivedPaid, // reporter has no entitlement
    ]) {
      assert.equal(
        await status(
          filePromptReport(reporter, {
            promptId: target.id,
            revisionId: target.revisionId,
            reason: "unsafe",
            details: "Attempting to report a non-reportable listing.",
          }),
        ),
        404,
      );
    }
  });

  it("allows an entitled buyer to report an owner-archived paid prompt, unless the creator is banned", async () => {
    const detail = await getPromptDetail(prompts.archivedPaid.slug, buyer);
    assert.equal(detail?.viewer.canReport, true);
    assert.equal(detail?.viewer.hasOpenReport, false);

    const filed = await filePromptReport(buyer, {
      promptId: prompts.archivedPaid.id,
      revisionId: prompts.archivedPaid.revisionId,
      reason: "copied",
      details: "Purchased prompt was copied verbatim from another site.",
    });
    assert.equal(filed.status, "open");

    // Entitled buyer still keeps read access on a banned creator's archived paid prompt, but cannot report it.
    const bannedDetail = await getPromptDetail(prompts.bannedArchivedPaid.slug, buyer);
    assert.equal(bannedDetail?.locked, false);
    assert.equal(bannedDetail?.viewer.canReport, false);
    assert.equal(
      await status(
        filePromptReport(buyer, {
          promptId: prompts.bannedArchivedPaid.id,
          revisionId: prompts.bannedArchivedPaid.revisionId,
          reason: "copied",
          details: "Attempting to report a banned creator's archived paid prompt.",
        }),
      ),
      404,
    );
  });

  it("enforces report_guard and report_prompt_immutable directly in SQL and preserves ON DELETE SET NULL", async () => {
    // Own prompt blocked in SQL
    await assert.rejects(
      db.report.create({
        data: {
          promptId: prompts.public.id,
          revisionId: prompts.public.revisionId,
          reporterId: owner,
          reason: "other",
          details: "Direct SQL self-report attempt.",
        },
      }),
      /prompy_report_own_prompt/,
    );

    // Draft blocked in SQL
    await assert.rejects(
      db.report.create({
        data: {
          promptId: prompts.draft.id,
          revisionId: prompts.draft.revisionId,
          reporterId: reporter,
          reason: "other",
          details: "Direct SQL draft report attempt.",
        },
      }),
      /prompy_report_not_allowed/,
    );

    // Short details blocked in SQL (including 9 Unicode code points with an astral emoji)
    await assert.rejects(
      db.report.create({
        data: {
          promptId: prompts.public.id,
          revisionId: prompts.public.revisionId,
          reporterId: reporter,
          reason: "other",
          details: "abcdefgh😀",
        },
      }),
      /prompy_report_details_required/,
    );

    // Pre-resolved insert blocked in SQL
    await assert.rejects(
      db.report.create({
        data: {
          promptId: prompts.public.id,
          revisionId: prompts.public.revisionId,
          reporterId: reporter,
          reason: "other",
          details: "Direct SQL pre-dismissed report attempt.",
          status: "dismissed",
        },
      }),
      /prompy_report_initial_state/,
    );

    // Deleting a reporter user sets reporter_id = NULL cleanly; moving prompt_id is refused.
    const tempUser = await makeUser("temp-del");
    const filed = await filePromptReport(tempUser, {
      promptId: prompts.public.id,
      revisionId: prompts.public.revisionId,
      reason: "spam",
      details: "Temporary user filing a valid report before deletion.",
    });

    await assert.rejects(
      db.report.update({ where: { id: filed.id }, data: { promptId: bulkPrompts[0].id } }),
      /cannot be changed|prompt_id/i,
    );

    await db.user.delete({ where: { id: tempUser } });
    const afterDelete = await db.report.findUniqueOrThrow({ where: { id: filed.id } });
    assert.equal(afterDelete.reporterId, null);
  });
});
