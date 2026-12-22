import "server-only";
import { db } from "@/lib/db";
import { Prisma } from "@/lib/generated/prisma/client";
import { PREVIEW_COPY_MESSAGE, previewRepeatsPrompt } from "@/lib/drafts/preview";
import { missingForReady } from "@/lib/library/readiness";
import type { MissingField } from "@/lib/library/types";
import { getSettings } from "./settings";
import { HttpError } from "./http-error";
import { requirePaidEligibility } from "./paid-eligibility";
import { lockOwnedPrompt } from "./prompt-lock";
import { addToWindow, readWindow } from "./rate-limit";

/**
 * The owner's side of the publishing workflow (issue 11): submit, withdraw,
 * start or discard an update, archive and restore. Staff decisions happen only
 * on the admin website through database functions (docs/review-admin.md).
 *
 * Every function takes the owner from the session, locks the prompt row
 * first (the order the staff functions use too) and re-reads it, so two
 * requests on one prompt run one after the other and the second sees the
 * first one's result. Database triggers refuse any move the workflow does not
 * allow, whatever this code does.
 */

type Tx = Prisma.TransactionClient;

const OPEN_STATES = ["editing", "submitted", "changes_requested"] as const;
const TX_OPTIONS = { maxWait: 10_000, timeout: 20_000 } as const;

const DAY_SECONDS = 86_400;
const dayKey = (ownerId: string) => `submit:${ownerId}`;

const stale = () => new HttpError(409, "This prompt changed in another tab or window. Reload to see its current state.");

/** The prompt and its open version (if any), after locking the prompt. */
async function loadLocked(tx: Tx, ownerId: string, promptId: string) {
  await lockOwnedPrompt(tx, ownerId, promptId);
  const prompt = await tx.prompt.findFirst({
    where: { id: promptId, ownerId },
    select: {
      id: true,
      status: true,
      visibility: true,
      access: true,
      publishedRevisionId: true,
      archivedByStaff: true,
      revisions: {
        where: { state: { in: [...OPEN_STATES] } },
        take: 1,
        select: {
          id: true,
          state: true,
          summary: true,
          lockedPreview: true,
          proposedAccess: true,
          hub: { select: { isActive: true } },
          body: { select: { revisionId: true } },
        },
      },
    },
  });
  if (!prompt) throw new HttpError(404, "Prompt not found.");
  return { prompt, open: prompt.revisions[0] ?? null };
}

/**
 * The public preview is shown to everyone and indexed, so it may not repeat
 * the prompt or any of its model versions. Checked again at submission for
 * drafts saved before the editor checked it.
 */
async function previewCopiesBody(tx: Tx, revisionId: string, preview: string): Promise<boolean> {
  const [main, variants] = await Promise.all([
    tx.promptRevisionBody.findUnique({ where: { revisionId }, select: { body: true } }),
    tx.promptVariantBody.findMany({ where: { variant: { revisionId } }, select: { body: true } }),
  ]);
  return [main, ...variants].some((row) => row !== null && previewRepeatsPrompt(preview, row.body));
}

type SubmitResult ={ ok: true } | { ok: false; missing: MissingField[] };

/**
 * Submits the open version for review: a first version (draft or changes
 * requested), or an update of a live prompt. `revisionId` is the version the
 * owner's page showed; anything else is a 409. Submitting what is already in
 * review is a no-op. `onSent` runs after the save, and not for a no-op.
 */
export async function submitForReview(
  ownerId: string,
  promptId: string,
  revisionId: string,
  onSent?: (sent: { submission: "new" | "update"; access: "free" | "paid" }) => void,
): Promise<SubmitResult> {
  let sent: Parameters<NonNullable<typeof onSent>>[0] | null = null;
  // Read before the transaction: the limits are the admins' current settings (cached up to a minute).
  const limits = await getSettings();
  const result = await db.$transaction(async (tx) => {
    const { prompt, open } = await loadLocked(tx, ownerId, promptId);
    if (!open || open.id !== revisionId) throw stale();
    // Already in review (a retry): a no-op that costs nothing.
    if (open.state === "submitted") return { ok: true as const };

    const isUpdate = prompt.publishedRevisionId !== null;
    if (!isUpdate && prompt.status !== "draft" && prompt.status !== "changes_requested") throw stale();
    if (isUpdate && prompt.archivedByStaff) {
      throw new HttpError(409, "This prompt was taken down, so it can't be updated.");
    }

    const paid = (open.proposedAccess ?? prompt.access) === "paid";
    const missing = missingForReady({
      summary: open.summary,
      hasBody: open.body !== null,
      hasActiveHub: Boolean(open.hub?.isActive),
      paid,
      preview: open.lockedPreview,
    });
    // An incomplete submission is refused before anything is counted.
    if (missing.length) return { ok: false as const, missing };
    // A prompt already sold as paid may keep being updated; anything newly paid needs eligibility.
    if (paid && !(isUpdate && prompt.access === "paid")) await requirePaidEligibility(ownerId, tx, limits);
    // Only a paid prompt shows its preview; a free draft may keep a hidden one.
    if (paid && open.lockedPreview && (await previewCopiesBody(tx, open.id, open.lockedPreview))) {
      throw new HttpError(422, PREVIEW_COPY_MESSAGE);
    }

    // Under the owner lock nobody else can submit for this owner's prompt, but
    // two of their prompts can be submitted at once: the advisory lock keeps
    // the count honest across them.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`submit:${ownerId}`}))`;
    const waiting = await tx.promptRevision.count({
      where: { state: "submitted", prompt: { ownerId } },
    });
    if (waiting >= limits.waiting_in_review) {
      throw new HttpError(429, `You can have ${limits.waiting_in_review} prompts waiting for review at once. Wait for a decision first.`);
    }
    // The daily count is checked and added under the same lock and commits (or
    // rolls back) with the submission itself.
    if ((await readWindow(dayKey(ownerId), DAY_SECONDS, tx)) >= limits.submissions_per_day) {
      throw new HttpError(429, `You can submit ${limits.submissions_per_day} times a day. Try again tomorrow.`);
    }
    await addToWindow(dayKey(ownerId), DAY_SECONDS, 1, tx);

    await tx.promptRevision.update({
      where: { id: open.id },
      data: { state: "submitted", submittedAt: new Date() },
    });
    if (!isUpdate) {
      // Submitting means the owner wants it listed: visibility is public from now on.
      await tx.prompt.update({ where: { id: prompt.id }, data: { status: "submitted", visibility: "public" } });
    } else {
      await tx.prompt.update({ where: { id: prompt.id }, data: { updatedAt: new Date() } });
    }
    sent = { submission: isUpdate ? "update" : "new", access: paid ? "paid" : "free" };
    return { ok: true as const };
  }, TX_OPTIONS);
  if (sent) onSent?.(sent);
  return result;
}

/** Takes a version back out of review before a decision. */
export async function withdrawSubmission(ownerId: string, promptId: string, revisionId: string): Promise<void> {
  await db.$transaction(async (tx) => {
    const { prompt, open } = await loadLocked(tx, ownerId, promptId);
    if (!open || open.id !== revisionId) {
      throw new HttpError(409, "A reviewer already decided on this version, or it changed. Reload to see the result.");
    }
    if (open.state !== "submitted") return;
    await tx.promptRevision.update({ where: { id: open.id }, data: { state: "editing", submittedAt: null } });
    if (prompt.publishedRevisionId === null) {
      // Back to a draft the owner wants listed: the Ready stage.
      await tx.prompt.update({ where: { id: prompt.id }, data: { status: "draft" } });
    } else {
      await tx.prompt.update({ where: { id: prompt.id }, data: { updatedAt: new Date() } });
    }
  }, TX_OPTIONS);
}

/**
 * Opens an update of a live (or owner-archived) prompt: a new version that
 * copies the live one, which stays listed until the update is approved.
 * Returns the open version's id; an update that is already open is returned
 * as it is.
 */
export async function startUpdate(ownerId: string, promptId: string): Promise<string> {
  try {
    return await db.$transaction(async (tx) => {
      const { prompt, open } = await loadLocked(tx, ownerId, promptId);
      if (prompt.publishedRevisionId === null || (prompt.status !== "published" && prompt.status !== "archived")) {
        throw new HttpError(409, "Only published prompts can be updated.");
      }
      if (prompt.archivedByStaff) throw new HttpError(409, "This prompt was taken down, so it can't be updated.");
      if (open) return open.id;
      return copyRevision(tx, prompt.id, prompt.publishedRevisionId, ownerId);
    }, TX_OPTIONS);
  } catch (error) {
    // prompt_revision_one_open_idx: another request opened one first.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw stale();
    throw error;
  }
}

/** Copies a version's listing, text, example, tags and model versions into a new editing version. */
async function copyRevision(tx: Tx, promptId: string, fromId: string, authorId: string): Promise<string> {
  const [from, latest, prompt] = await Promise.all([
    tx.promptRevision.findUniqueOrThrow({
      where: { id: fromId },
      select: {
        title: true,
        summary: true,
        hubId: true,
        language: true,
        intendedUse: true,
        requirements: true,
        usageInstructions: true,
        limitations: true,
        attribution: true,
        lockedPreview: true,
        bestModel: true,
        placeholders: true,
        contentHash: true,
        body: { select: { body: true } },
        tags: { select: { tagId: true } },
        variants: {
          select: {
            id: true,
            modelName: true,
            position: true,
            isRecommended: true,
            body: { select: { body: true } },
          },
        },
        examples: {
          select: {
            variantId: true,
            position: true,
            sampleInputLabel: true,
            sampleInput: true,
            sampleAssetKey: true,
            output: true,
            outputKind: true,
            outputImageUrl: true,
            outputUrl: true,
            modelName: true,
            generatedOn: true,
            isSynthetic: true,
          },
        },
      },
    }),
    tx.promptRevision.findFirst({ where: { promptId }, orderBy: { version: "desc" }, select: { version: true } }),
    tx.prompt.findUniqueOrThrow({ where: { id: promptId }, select: { access: true, priceMinor: true, currency: true } }),
  ]);

  const created = await tx.promptRevision.create({
    data: {
      promptId,
      version: (latest?.version ?? 0) + 1,
      authorId,
      title: from.title,
      summary: from.summary,
      hubId: from.hubId,
      language: from.language,
      intendedUse: from.intendedUse,
      requirements: from.requirements,
      usageInstructions: from.usageInstructions,
      limitations: from.limitations,
      attribution: from.attribution,
      lockedPreview: from.lockedPreview,
      bestModel: from.bestModel,
      placeholders: from.placeholders ?? [],
      contentHash: from.contentHash,
      // The live price, so the editor shows it; applied again only if changed and approved.
      proposedAccess: prompt.access,
      proposedPriceMinor: prompt.access === "paid" ? prompt.priceMinor : null,
      proposedCurrency: prompt.access === "paid" ? prompt.currency : null,
    },
    select: { id: true },
  });

  if (from.body) await tx.promptRevisionBody.create({ data: { revisionId: created.id, body: from.body.body } });
  if (from.tags.length) {
    await tx.revisionTag.createMany({ data: from.tags.map(({ tagId }) => ({ revisionId: created.id, tagId })) });
  }
  const variantIds = new Map<string, string>();
  for (const variant of from.variants) {
    const copy = await tx.promptVariant.create({
      data: {
        revisionId: created.id,
        modelName: variant.modelName,
        position: variant.position,
        isRecommended: variant.isRecommended,
        ...(variant.body ? { body: { create: { body: variant.body.body } } } : {}),
      },
      select: { id: true },
    });
    variantIds.set(variant.id, copy.id);
  }
  if (from.examples.length) {
    await tx.example.createMany({
      data: from.examples.map(({ variantId, ...example }) => ({
        ...example,
        revisionId: created.id,
        variantId: variantId ? (variantIds.get(variantId) ?? null) : null,
      })),
    });
  }
  return created.id;
}

/** Throws away an update that is not in review. The live version is untouched. */
export async function discardUpdate(ownerId: string, promptId: string, revisionId: string): Promise<void> {
  await db.$transaction(async (tx) => {
    const { prompt, open } = await loadLocked(tx, ownerId, promptId);
    if (prompt.publishedRevisionId === null) throw new HttpError(409, "Only an update of a published prompt can be discarded.");
    if (!open) return;
    if (open.id !== revisionId) throw stale();
    if (open.state === "submitted") throw new HttpError(409, "This update is in review. Withdraw it first.");
    await tx.promptRevision.delete({ where: { id: open.id } });
  }, TX_OPTIONS);
}

/** Unlists a published prompt. Its stars and buyers' access are kept. */
export async function archivePrompt(ownerId: string, promptId: string): Promise<void> {
  await db.$transaction(async (tx) => {
    const { prompt } = await loadLocked(tx, ownerId, promptId);
    if (prompt.status === "archived") return;
    if (prompt.status !== "published") throw new HttpError(409, "Only published prompts can be archived.");
    await tx.prompt.update({ where: { id: prompt.id }, data: { status: "archived", archivedAt: new Date() } });
  }, TX_OPTIONS);
}

/** Lists a prompt the owner archived again, with the same approved version. */
export async function restorePrompt(ownerId: string, promptId: string): Promise<void> {
  await db.$transaction(async (tx) => {
    const { prompt } = await loadLocked(tx, ownerId, promptId);
    if (prompt.status === "published") return;
    if (prompt.status !== "archived" || prompt.publishedRevisionId === null || prompt.visibility !== "public") {
      throw new HttpError(409, "Only archived prompts can be restored.");
    }
    if (prompt.archivedByStaff) {
      throw new HttpError(409, "Prompy staff took this prompt down, so only they can restore it.");
    }
    await tx.prompt.update({ where: { id: prompt.id }, data: { status: "published", archivedAt: null } });
  }, TX_OPTIONS);
}
