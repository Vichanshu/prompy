import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { db } from "@/lib/db";
import { Prisma } from "@/lib/generated/prisma/client";
import { LIMITS } from "@/lib/drafts/limits";
import {
  detectPlaceholders,
  isHashedTagSlug,
  makePromptSlug,
  minorToRupees,
  normaliseForHash,
  placeholderLabel,
  sameTagName,
} from "@/lib/drafts/text";
import type { DraftRecord, DraftSummary } from "@/lib/drafts/types";
import type { DraftValues } from "@/lib/drafts/validation";
import { publicPromptWhere } from "@/lib/discovery/listing";
import { serverEnv } from "./env";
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
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Longest a draft creation transaction may run, including its wait for the owner lock. */
const CREATE_TIMEOUT_MS = 20_000;

const notFound = () => new HttpError(404, "Prompt not found.");
const isUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

export async function createDraft(
  ownerId: string,
  values: DraftValues,
  quota: number = LIMITS.draftsPerUser,
): Promise<DraftRecord> {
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
        if (held >= quota) {
          throw new HttpError(409, `You can keep up to ${quota} drafts. Delete one first.`);
        }
        const prompt = await tx.prompt.create({
          data: {
            slug,
            ownerId,
            revisions: { create: { version: 1, authorId: ownerId, title: values.title } },
          },
          select: { id: true, revisions: { select: { id: true } } },
        });
        await applyValues(tx, prompt.id, prompt.revisions[0]!.id, values);
        return readOwned(tx, ownerId, prompt.id);
      // Requests for one owner queue on the lock above, so the time limit
      // covers the wait as well as the work (Prisma's default is 5 seconds).
      }, { timeout: CREATE_TIMEOUT_MS });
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
): Promise<DraftRecord> {
  if (!UUID.test(promptId)) throw notFound();
  return db.$transaction(async (tx) => {
    const target = await findEditable(tx, ownerId, promptId);
    await applyValues(tx, target.promptId, target.revisionId, values);
    return readOwned(tx, ownerId, promptId);
  });
}

export async function getOwnDraft(ownerId: string, promptId: string): Promise<DraftRecord> {
  if (!UUID.test(promptId)) throw notFound();
  return readOwned(db, ownerId, promptId);
}

export async function listOwnDrafts(ownerId: string, limit: number = LIMITS.draftsPerUser): Promise<DraftSummary[]> {
  const prompts = await db.prompt.findMany({
    where: { ownerId, status: { in: [...EDITABLE_STATUSES] } },
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    take: limit,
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
  const [hubs, tags] = await Promise.all([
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
    hubs,
    aiTools: tags.filter((tag) => tag.kind === "ai_tool").map((tag) => tag.name),
    topics: tags.filter((tag) => tag.kind !== "ai_tool").map((tag) => tag.name),
  };
}

// ---------------------------------------------------------------------------

async function findEditable(tx: Tx, ownerId: string, promptId: string) {
  // Wait for a delete or visibility change on this prompt, then read it fresh.
  await lockOwnedPrompt(tx, ownerId, promptId);
  const prompt = await tx.prompt.findFirst({
    where: { id: promptId, ownerId },
    select: {
      id: true,
      status: true,
      revisions: {
        where: { state: { in: [...EDITABLE_REVISION_STATES] } },
        orderBy: { version: "desc" },
        take: 1,
        select: { id: true },
      },
    },
  });
  if (!prompt) throw notFound();
  const revision = prompt.revisions[0];
  if (!revision || !(EDITABLE_STATUSES as readonly string[]).includes(prompt.status)) {
    throw new HttpError(409, "This prompt can't be edited here.");
  }
  return { promptId: prompt.id, revisionId: revision.id };
}

/** Writes every editable part of a draft. Runs inside the caller's transaction. */
async function applyValues(tx: Tx, promptId: string, revisionId: string, values: DraftValues) {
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
      placeholders,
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

  await tx.example.deleteMany({ where: { revisionId } });
  if (values.exampleOutput) {
    await tx.example.create({
      data: {
        revisionId,
        position: 0,
        sampleInput: values.exampleInput || null,
        output: values.exampleOutput,
        modelName: values.exampleModel || null,
      },
    });
  }

  await replaceTags(tx, revisionId, values);

  await tx.prompt.update({
    where: { id: promptId },
    data: {
      access: values.access,
      priceMinor: values.priceMinor,
      currency: values.access === "paid" ? "INR" : null,
    },
  });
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
async function readOwned(client: Tx | typeof db, ownerId: string, promptId: string): Promise<DraftRecord> {
  const prompt = await client.prompt.findFirst({
    where: { id: promptId, ownerId },
    select: {
      id: true,
      slug: true,
      access: true,
      priceMinor: true,
      updatedAt: true,
      revisions: {
        where: { state: { in: [...EDITABLE_REVISION_STATES] } },
        orderBy: { version: "desc" },
        take: 1,
        select: {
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
            orderBy: { position: "asc" },
            take: 1,
            select: { sampleInput: true, output: true, modelName: true },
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
  return {
    id: prompt.id,
    slug: prompt.slug,
    updatedAt: prompt.updatedAt.toISOString(),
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
      exampleInput: example?.sampleInput ?? "",
      exampleOutput: example?.output ?? "",
      exampleModel: example?.modelName ?? "",
      access: prompt.access,
      price: minorToRupees(prompt.priceMinor),
    },
  };
}
