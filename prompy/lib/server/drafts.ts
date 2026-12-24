import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { db } from "@/lib/db";
import { Prisma } from "@/lib/generated/prisma/client";
import {
  detectPlaceholders,
  isHashedTagSlug,
  makePromptSlug,
  minorToRupees,
  normaliseForHash,
  placeholderLabel,
  sameTagName,
} from "@/lib/drafts/text";
import type { DraftRecord, DraftSummary, DraftWorkflow } from "@/lib/drafts/types";
import { missingForReady } from "@/lib/library/readiness";
import { stageOf } from "@/lib/library/types";
import type { DraftValues } from "@/lib/drafts/validation";
import { publicPromptWhere } from "@/lib/discovery/listing";
import { serverEnv } from "./env";
import { SETTINGS } from "@/lib/settings/definitions";
import { getSettings } from "./settings";
import { readPaidEligibility, requirePaidEligibility } from "./paid-eligibility";
import { lockOwnedPrompt } from "./prompt-lock";
import { HttpError } from "./http-error";

/**
 * Drafts: a private prompt with one editable revision. Every function takes the
 * owner's id from the session and only ever touches rows that owner holds.
 * A prompt that is missing or someone else's looks the same: not found.
 */

type Tx = Prisma.TransactionClient;

const EDITABLE_STATUSES = ["draft", "changes_requested"] as const;
export const EDITABLE_REVISION_STATES = ["editing", "changes_requested"] as const;
const OPEN_REVISION_STATES = ["editing", "submitted", "changes_requested"] as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Complete draft writes include the owner lock, body, examples and taxonomy. */
const SAVE_TIMEOUT_MS = 20_000;

const notFound = () => new HttpError(404, "Prompt not found.");
const isUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

export async function createDraft(
  ownerId: string,
  values: DraftValues,
  quota?: number,
): Promise<DraftRecord> {
  // The admins' current settings, read before any transaction opens; a caller (a test) may name a quota.
  const settings = await getSettings();
  const allowed = quota ?? settings.drafts_per_account;
  for (let attempt = 0; attempt < 3; attempt++) {
    const slug = makePromptSlug(values.title, randomBytes(3).toString("hex"));
    try {
      // One transaction: the quota check, the insert and the read-back, so a
      // failure anywhere leaves nothing behind for the editor to duplicate.
      return await db.$transaction(async (tx) => {
        // Serialise creations per owner so two requests cannot both pass the quota check.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${ownerId}))`;
        const held = await tx.prompt.count({
          where: { ownerId, status: { in: [...EDITABLE_STATUSES] } },
        });
        if (held >= allowed) {
          throw new HttpError(409, `You can keep up to ${allowed} drafts. Delete one first.`);
        }
        const prompt = await tx.prompt.create({
          data: {
            slug,
            ownerId,
            revisions: { create: { version: 1, authorId: ownerId, title: values.title } },
          },
          select: { id: true, revisions: { select: { id: true } } },
        });
        if (values.access === "paid") await requirePaidEligibility(ownerId, tx, settings);
        const exampleId = await applyValues(tx, prompt.id, prompt.revisions[0]!.id, values);
        return readOwned(tx, ownerId, prompt.id, exampleId);
      // Requests for one owner queue on the lock above, so the time limit
      // covers the wait as well as the work (Prisma's default is 5 seconds).
      }, { timeout: SAVE_TIMEOUT_MS });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
    }
  }
  throw new HttpError(500, "Could not create the draft. Try again.");
}

export async function updateDraft(
  ownerId: string,
  promptId: string,
  values: DraftValues,
  /** The version the editor loaded; a different open version is a 409. */
  expectedRevisionId: string | null = null,
): Promise<DraftRecord> {
  if (!UUID.test(promptId)) throw notFound();
  const settings = await getSettings();
  return db.$transaction(async (tx) => {
    const target = await findEditable(tx, ownerId, promptId);
    if (expectedRevisionId && target.revisionId !== expectedRevisionId.toLowerCase()) {
      throw new HttpError(409, "This prompt changed in another tab or window. Reload to see the latest version.");
    }
    // Asked only when the price is first set: a draft already marked paid keeps saving, and submission checks it.
    if (values.access === "paid" && target.access !== "paid" && !target.livePaid) await requirePaidEligibility(ownerId, tx, settings);
    const exampleId = await applyValues(tx, target.promptId, target.revisionId, values, target.isUpdate);
    return readOwned(tx, ownerId, promptId, exampleId);
  }, { timeout: SAVE_TIMEOUT_MS });
}

export async function getOwnDraft(ownerId: string, promptId: string): Promise<DraftRecord> {
  if (!UUID.test(promptId)) throw notFound();
  return readOwned(db, ownerId, promptId);
}

// Lists up to the largest quota an admin can set, never the current quota: lowering the quota must not hide drafts already held.
export async function listOwnDrafts(ownerId: string, limit: number = SETTINGS.drafts_per_account.max): Promise<DraftSummary[]> {
  const take = limit;
  const prompts = await db.prompt.findMany({
    where: { ownerId, status: { in: [...EDITABLE_STATUSES] } },
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    take,
    select: {
      id: true,
      access: true,
      updatedAt: true,
      revisions: {
        where: { state: { in: [...EDITABLE_REVISION_STATES] } },
        orderBy: { version: "desc" },
        take: 1,
        select: { title: true },
      },
    },
  });
  return prompts.map((prompt) => ({
    id: prompt.id,
    title: prompt.revisions[0]?.title ?? "Untitled prompt",
    access: prompt.access,
    updatedAt: prompt.updatedAt.toISOString(),
  }));
}

/**
 * Suggestions for the editor: hubs, plus tags that are already public (used by
 * a published prompt visible to everyone) or that the caller's own drafts use.
 * Tags that only other people's drafts use are never offered.
 */
export async function listEditorOptions(ownerId: string) {
  const [paid, hubs, tags] = await Promise.all([
    readPaidEligibility(ownerId),
    db.hub.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: { slug: true, name: true },
    }),
    db.tag.findMany({
      where: {
        OR: [
          { revisions: { some: { revision: { publishedFor: { is: publicPromptWhere(serverEnv.showSampleContent) } } } } },
          { revisions: { some: { revision: { prompt: { ownerId } } } } },
        ],
      },
      orderBy: { name: "asc" },
      select: { name: true, kind: true },
      take: 500,
    }),
  ]);
  return {
    paid,
    hubs,
    aiTools: tags.filter((tag) => tag.kind === "ai_tool").map((tag) => tag.name),
    topics: tags.filter((tag) => tag.kind !== "ai_tool").map((tag) => tag.name),
  };
}

// ---------------------------------------------------------------------------

async function findEditable(tx: Tx, ownerId: string, promptId: string) {
  // Wait for a delete, submission or visibility change on this prompt, then read it fresh.
  await lockOwnedPrompt(tx, ownerId, promptId);
  const prompt = await tx.prompt.findFirst({
    where: { id: promptId, ownerId },
    select: {
      id: true,
      status: true,
      access: true,
      publishedRevisionId: true,
      archivedByStaff: true,
      revisions: {
        where: { state: { in: [...EDITABLE_REVISION_STATES] } },
        orderBy: { version: "desc" },
        take: 1,
        select: { id: true, proposedAccess: true },
      },
    },
  });
  if (!prompt) throw notFound();
  const revision = prompt.revisions[0];
  // An update of a live prompt is edited like a draft while it is not in review.
  const isUpdate =
    prompt.publishedRevisionId !== null &&
    (prompt.status === "published" || prompt.status === "archived") &&
    !prompt.archivedByStaff;
  if (!revision || !(isUpdate || (EDITABLE_STATUSES as readonly string[]).includes(prompt.status))) {
    throw new HttpError(409, "This prompt can't be edited here.");
  }
  const access = isUpdate ? (revision.proposedAccess ?? prompt.access) : prompt.access;
  // Already on sale as paid: an update may move back to paid after proposing free.
  const livePaid = isUpdate && prompt.access === "paid";
  return { promptId: prompt.id, revisionId: revision.id, isUpdate, access, livePaid };
}

/** Writes every editable part of a draft. Runs inside the caller's transaction. */
async function applyValues(tx: Tx, promptId: string, revisionId: string, values: DraftValues, isUpdate = false) {
  let hubId: string | null = null;
  if (values.hubSlug) {
    const hub = await tx.hub.findFirst({
      where: { slug: values.hubSlug, isActive: true },
      select: { id: true },
    });
    if (!hub) throw new HttpError(400, "Choose a hub from the list.");
    hubId = hub.id;
  }

  const placeholders = detectPlaceholders(values.body).map((key) => ({
    key,
    label: placeholderLabel(key),
  }));
  await tx.promptRevision.update({
    where: { id: revisionId },
    data: {
      title: values.title,
      summary: values.summary,
      hubId,
      language: values.language,
      usageInstructions: values.usageInstructions,
      requirements: values.requirements,
      limitations: values.limitations,
      attribution: values.attribution || null,
      lockedPreview: values.preview || null,
      placeholders,
      // An update's price waits for review on its version; a draft's is set
      // on the prompt directly (nothing is listed yet).
      ...(isUpdate
        ? {
            proposedAccess: values.access,
            proposedPriceMinor: values.priceMinor,
            proposedCurrency: values.access === "paid" ? "INR" : null,
          }
        : {}),
      contentHash: values.body
        ? createHash("sha256").update(normaliseForHash(values.body)).digest("hex")
        : null,
    },
  });

  if (values.body) {
    await tx.promptRevisionBody.upsert({
      where: { revisionId },
      create: { revisionId, body: values.body },
      update: { body: values.body },
    });
  } else {
    await tx.promptRevisionBody.deleteMany({ where: { revisionId } });
  }

  // Select the editor's example within this revision. Legacy clients select the
  // first main example; an explicit identity never retargets a surviving row.
  const main = await tx.example.findFirst({
    where: { revisionId, variantId: null, ...(values.exampleId !== undefined ? { id: values.exampleId || "00000000-0000-0000-0000-000000000000" } : {}) },
    orderBy: { position: "asc" },
    select: { id: true, outputImageUrl: true, outputUrl: true, outputKind: true },
  });
  const imageUrl = values.exampleImageUrl ?? main?.outputImageUrl ?? "";
  const visitUrl = values.exampleUrl ?? main?.outputUrl ?? "";
  const kind = values.exampleKind ?? main?.outputKind ?? "";
  if (!values.exampleOutput && !imageUrl && !visitUrl && (values.exampleInput || values.exampleModel || kind)) {
    throw new HttpError(400, "Add the example output this input and tool produced.");
  }
  let editedId = main?.id ?? "";
  const example = {
    sampleInput: values.exampleInput || null,
    output: values.exampleOutput,
    modelName: values.exampleModel || null,
    ...(values.exampleImageUrl !== undefined ? { outputImageUrl: imageUrl || null } : {}),
    ...(values.exampleUrl !== undefined ? { outputUrl: visitUrl || null } : {}),
    ...(values.exampleKind !== undefined ? { outputKind: values.exampleKind || null } : {}),
  };
  const hasOutput = Boolean(values.exampleOutput || imageUrl || visitUrl);
  if (hasOutput && main) {
    await tx.example.update({ where: { id: main.id }, data: example });
  } else if (hasOutput) {
    const created = await tx.example.create({ data: { revisionId, position: 0, ...example }, select: { id: true } });
    editedId = created.id;
  } else if (main) {
    await tx.example.delete({ where: { id: main.id } });
    editedId = "";
  }

  await replaceTags(tx, revisionId, values);

  await tx.prompt.update({
    where: { id: promptId },
    data: isUpdate
      ? { updatedAt: new Date() }
      : {
          access: values.access,
          priceMinor: values.priceMinor,
          currency: values.access === "paid" ? "INR" : null,
        },
  });
  return editedId;
}

/**
 * Tags are shared rows keyed by slug. Missing ones are created (topic or AI
 * tool). An existing tag is reused only if it is the same kind of thing: a name
 * already used as an AI tool cannot be reused as a topic, or the other way
 * round, so nothing is silently moved or dropped.
 *
 * Names with no Latin letters share a short hashed slug (see normaliseTag). If
 * two different names ever hash to the same slug, saving stops with a clear
 * message instead of attaching the other name's tag.
 */
async function replaceTags(tx: Tx, revisionId: string, values: DraftValues) {
  const wanted = [
    ...values.tags.map((tag) => ({ ...tag, kind: "topic" as const })),
    ...values.aiTools.map((tag) => ({ ...tag, kind: "ai_tool" as const })),
  ];
  await tx.revisionTag.deleteMany({ where: { revisionId } });
  if (!wanted.length) return;
  await tx.tag.createMany({
    data: wanted.map(({ name, slug, kind }) => ({ name, slug, kind })),
    skipDuplicates: true,
  });
  const rows = await tx.tag.findMany({
    where: { slug: { in: wanted.map((tag) => tag.slug) } },
    select: { id: true, slug: true, name: true, kind: true },
  });
  const bySlug = new Map(rows.map((row) => [row.slug, row]));
  for (const tag of wanted) {
    const existing = bySlug.get(tag.slug);
    // Removed by an admin between the insert and this read.
    if (!existing) throw new HttpError(409, "The tags changed while saving. Save again.");
    if (isHashedTagSlug(existing.slug) && !sameTagName(existing.name, tag.name)) {
      throw new HttpError(400, `"${tag.name}" clashes with the existing tag "${existing.name}". Reword it slightly.`);
    }
    if ((existing.kind === "ai_tool") !== (tag.kind === "ai_tool")) {
      const usedAs = existing.kind === "ai_tool" ? "an AI tool" : "a topic tag";
      const wantedAs = tag.kind === "ai_tool" ? "Works with" : "Tags";
      throw new HttpError(400, `"${tag.name}" is already used as ${usedAs}. Remove it from ${wantedAs} or rename it.`);
    }
  }
  await tx.revisionTag.createMany({
    data: rows.map((row) => ({ revisionId, tagId: row.id })),
    skipDuplicates: true,
  });
}

/** Reads a draft with the given client, so a transaction can read what it just wrote. */
async function readOwned(client: Tx | typeof db, ownerId: string, promptId: string, exampleId?: string): Promise<DraftRecord> {
  const prompt = await client.prompt.findFirst({
    where: { id: promptId, ownerId },
    select: {
      id: true,
      slug: true,
      access: true,
      priceMinor: true,
      updatedAt: true,
      status: true,
      visibility: true,
      publishedRevisionId: true,
      archivedByStaff: true,
      revisions: {
        // The open version: being written, in review (read-only) or sent back.
        where: { state: { in: [...OPEN_REVISION_STATES] } },
        orderBy: { version: "desc" },
        take: 1,
        select: {
          id: true,
          state: true,
          lockedPreview: true,
          proposedAccess: true,
          proposedPriceMinor: true,
          reviewDecisions: {
            where: { decision: { in: ["request_changes", "reject"] }, noteToAuthor: { not: null } },
            orderBy: { createdAt: "desc" },
            take: 1,
            select: { decision: true, noteToAuthor: true, createdAt: true },
          },
          title: true,
          summary: true,
          language: true,
          usageInstructions: true,
          requirements: true,
          limitations: true,
          attribution: true,
          hub: { select: { slug: true, isActive: true } },
          body: { select: { body: true } },
          examples: {
            where: { variantId: null, ...(exampleId !== undefined ? { id: exampleId || "00000000-0000-0000-0000-000000000000" } : {}) },
            orderBy: { position: "asc" },
            take: 1,
            select: { id: true, sampleInput: true, output: true, modelName: true, outputImageUrl: true, outputUrl: true, outputKind: true },
          },
          tags: { select: { tag: { select: { name: true, kind: true } } } },
        },
      },
    },
  });
  const revision = prompt?.revisions[0];
  if (!prompt || !revision) throw notFound();
  const example = revision.examples[0];
  const tagNames = (kind: "topic" | "ai_tool") =>
    revision.tags
      .filter(({ tag }) => (kind === "ai_tool") === (tag.kind === "ai_tool"))
      .map(({ tag }) => tag.name)
      .sort((a, b) => a.localeCompare(b));
  const isUpdate = prompt.publishedRevisionId !== null;
  // An update shows the price it proposes; a draft shows the prompt's own.
  const access = isUpdate ? (revision.proposedAccess ?? prompt.access) : prompt.access;
  const priceMinor = isUpdate && revision.proposedAccess ? revision.proposedPriceMinor : prompt.priceMinor;
  const decision = revision.reviewDecisions[0];
  return {
    id: prompt.id,
    slug: prompt.slug,
    updatedAt: prompt.updatedAt.toISOString(),
    workflow: {
      stage: stageOf(prompt.status, prompt.visibility),
      revisionId: revision.id,
      revisionState: revision.state as DraftWorkflow["revisionState"],
      isUpdate,
      livePaid: isUpdate && prompt.access === "paid",
      takenDown: prompt.archivedByStaff,
      note:
        revision.state === "changes_requested" && decision?.noteToAuthor
          ? { decision: "request_changes", text: decision.noteToAuthor, at: decision.createdAt.toISOString() }
          : null,
      missing: missingForReady({
        summary: revision.summary,
        hasBody: Boolean(revision.body),
        hasActiveHub: Boolean(revision.hub?.isActive),
        paid: access === "paid",
        preview: revision.lockedPreview,
      }),
    },
    fields: {
      title: revision.title,
      summary: revision.summary,
      // A hidden hub cannot be chosen again, so the editor shows none.
      hub: revision.hub?.isActive ? revision.hub.slug : "",
      language: revision.language,
      tags: tagNames("topic"),
      aiTools: tagNames("ai_tool"),
      body: revision.body?.body ?? "",
      usageInstructions: revision.usageInstructions,
      requirements: revision.requirements,
      limitations: revision.limitations,
      attribution: revision.attribution ?? "",
      exampleId: example?.id ?? "",
      exampleInput: example?.sampleInput ?? "",
      exampleOutput: example?.output ?? "",
      exampleImageUrl: example?.outputImageUrl ?? "",
      exampleUrl: example?.outputUrl ?? "",
      exampleKind: example?.outputKind ?? "",
      exampleModel: example?.modelName ?? "",
      preview: revision.lockedPreview ?? "",
      access,
      price: minorToRupees(priceMinor),
    },
  };
}
