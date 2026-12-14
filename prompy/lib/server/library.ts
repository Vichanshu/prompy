import "server-only";
import { db } from "@/lib/db";
import { Prisma } from "@/lib/generated/prisma/client";
import { encodeCursor, type LibraryCursor } from "@/lib/library/query";
import { missingForReady } from "@/lib/library/readiness";
import {
  scopeOfStage,
  stageOf,
  type LibraryCounts,
  type LibraryItem,
  type LibraryPage,
  type LibraryScope,
  type LibraryStage,
  type MissingField,
  type StageCounts,
} from "@/lib/library/types";
import { HttpError } from "./http-error";
import { lockOwnedPrompt } from "./prompt-lock";

/**
 * The owner's library: list, delete, and move between Private and Ready to
 * publish. Every function takes the owner's id from the session and only
 * touches that owner's rows. A prompt that is missing or someone else's is the
 * same 404. Nothing here sets `published`: review and publishing are issue 11.
 */

const EDITABLE_REVISION_STATES = ["editing", "changes_requested"] as const;
/** Statuses a prompt can be deleted in, as long as it never sold or listed. */
const DELETABLE_STATUSES = ["draft", "changes_requested", "rejected"] as const;
const notFound = () => new HttpError(404, "Prompt not found.");

/** Each list's filter. Together they cover every status exactly once (see types.ts). */
export const SCOPE_WHERE: Record<LibraryScope, Prisma.PromptWhereInput> = {
  private: { status: "draft", visibility: "private" },
  drafts: {
    OR: [
      { status: "draft", visibility: "public" },
      { status: { in: ["submitted", "changes_requested", "rejected"] } },
    ],
  },
  published: { status: { in: ["published", "archived"] } },
};

const revisionSelect = {
  title: true,
  summary: true,
  hub: { select: { name: true, isActive: true } },
  // Only whether a body exists: the prompt text is never read for a list.
  body: { select: { revisionId: true } },
} satisfies Prisma.PromptRevisionSelect;

const librarySelect = {
  id: true,
  slug: true,
  type: true,
  access: true,
  status: true,
  visibility: true,
  starCount: true,
  updatedAt: true,
  publishedRevisionId: true,
  publishedRevision: { select: revisionSelect },
  // Newest revision in any state: an item in review has no editable one, but
  // still needs its title.
  revisions: { orderBy: { version: "desc" }, take: 1, select: { ...revisionSelect, state: true } },
} satisfies Prisma.PromptSelect;

type LibraryRow = Prisma.PromptGetPayload<{ select: typeof librarySelect }>;

function toItem(row: LibraryRow): LibraryItem {
  const latest = row.revisions[0] ?? null;
  const stage = stageOf(row.status, row.visibility);
  const live = stage === "published" || stage === "archived";
  const revision = live ? (row.publishedRevision ?? latest) : latest;
  const editable = latest !== null && (EDITABLE_REVISION_STATES as readonly string[]).includes(latest.state);
  return {
    id: row.id,
    slug: row.slug,
    title: revision?.title || "Untitled prompt",
    type: row.type,
    access: row.access,
    stage,
    hub: revision?.hub?.name ?? null,
    updatedAt: row.updatedAt.toISOString(),
    // Editing a live prompt needs the publishing workflow (issue 11), and an
    // item in review is locked until a reviewer decides.
    editable: editable && !live && stage !== "in_review",
    viewable: row.publishedRevisionId !== null,
    deletable: (DELETABLE_STATUSES as readonly string[]).includes(row.status) && row.publishedRevisionId === null,
    missing:
      (stage === "private" || stage === "ready") && latest
        ? missingForReady({
            summary: latest.summary,
            hasBody: Boolean(latest.body),
            hasActiveHub: Boolean(latest.hub?.isActive),
          })
        : [],
    stars: stage === "published" ? row.starCount : 0,
  };
}

export async function listLibrary(
  ownerId: string,
  scope: LibraryScope,
  limit: number,
  cursor: LibraryCursor | null,
): Promise<LibraryPage> {
  const rows = await db.prompt.findMany({
    where: {
      AND: [
        { ownerId },
        SCOPE_WHERE[scope],
        cursor
          ? {
              OR: [
                { updatedAt: { lt: cursor.updatedAt } },
                { updatedAt: cursor.updatedAt, id: { gt: cursor.id } },
              ],
            }
          : {},
      ],
    },
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    take: limit + 1,
    select: librarySelect,
  });
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    items: page.map(toItem),
    nextCursor: rows.length > limit && last ? encodeCursor({ updatedAt: last.updatedAt, id: last.id }) : null,
  };
}

/** The owner's live items, most starred first (ties: newest). */
export async function listTopPublished(ownerId: string, limit: number): Promise<LibraryItem[]> {
  const rows = await db.prompt.findMany({
    where: { ownerId, status: "published" },
    orderBy: [{ starCount: "desc" }, { publishedAt: "desc" }, { id: "asc" }],
    take: limit,
    select: librarySelect,
  });
  return rows.map(toItem);
}

/** How many of the owner's prompts are at each stage, in one grouped query. */
export async function countStages(ownerId: string): Promise<StageCounts> {
  const groups = await db.prompt.groupBy({
    by: ["status", "visibility"],
    where: { ownerId },
    _count: { _all: true },
  });
  const counts: StageCounts = {
    private: 0,
    ready: 0,
    in_review: 0,
    changes_requested: 0,
    not_approved: 0,
    published: 0,
    archived: 0,
  };
  for (const group of groups) counts[stageOf(group.status, group.visibility)] += group._count._all;
  return counts;
}

/** How many prompts the owner has in each list, for the section badges. */
export async function countLibrary(ownerId: string): Promise<LibraryCounts> {
  return libraryCountsFrom(await countStages(ownerId));
}

export function libraryCountsFrom(stages: StageCounts): LibraryCounts {
  const counts: LibraryCounts = { private: 0, drafts: 0, published: 0 };
  for (const stage of Object.keys(stages) as LibraryStage[]) counts[scopeOfStage(stage)] += stages[stage];
  return counts;
}

/**
 * Deletes a prompt that was never listed or sold. The prompt row is locked and
 * re-read first, so an edit or visibility change running at the same moment
 * finishes before this decides. Anything with an order, an entitlement or a
 * published revision is refused, so nobody else's copy is ever removed.
 */
export async function deletePrompt(ownerId: string, promptId: string): Promise<void> {
  try {
    await db.$transaction(async (tx) => {
      await lockOwnedPrompt(tx, ownerId, promptId);
      const prompt = await tx.prompt.findFirst({
        where: { id: promptId, ownerId },
        select: {
          status: true,
          publishedRevisionId: true,
          _count: { select: { orders: true, entitlements: true } },
        },
      });
      if (!prompt) throw notFound();
      const neverListed =
        (DELETABLE_STATUSES as readonly string[]).includes(prompt.status) && prompt.publishedRevisionId === null;
      if (!neverListed || prompt._count.orders > 0 || prompt._count.entitlements > 0) {
        throw new HttpError(409, "This prompt has been published or bought, so it can't be deleted.");
      }
      await tx.prompt.delete({ where: { id: promptId } });
    });
  } catch (error) {
    // A row that appeared after the checks (for example an order) still blocks the delete.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") {
      throw new HttpError(409, "This prompt has been published or bought, so it can't be deleted.");
    }
    throw error;
  }
}

/**
 * Moves a draft between Private (`private`) and Ready to publish (`public`,
 * still a draft). Ready prompts are invisible to everyone else: every public
 * query also needs status `published`, which only review (issue 11) can set.
 */
export async function setVisibility(
  ownerId: string,
  promptId: string,
  visibility: "private" | "public",
): Promise<{ ok: true } | { ok: false; missing: MissingField[] }> {
  return db.$transaction(async (tx) => {
    await lockOwnedPrompt(tx, ownerId, promptId);
    const prompt = await tx.prompt.findFirst({
      where: { id: promptId, ownerId },
      select: {
        status: true,
        visibility: true,
        revisions: {
          where: { state: { in: [...EDITABLE_REVISION_STATES] } },
          orderBy: { version: "desc" },
          take: 1,
          select: revisionSelect,
        },
      },
    });
    if (!prompt) throw notFound();
    if (prompt.status !== "draft") throw new HttpError(409, "Only drafts can be moved here.");
    if (prompt.visibility === visibility) return { ok: true };

    if (visibility === "public") {
      const revision = prompt.revisions[0];
      const missing: MissingField[] = revision
        ? missingForReady({
            summary: revision.summary,
            hasBody: Boolean(revision.body),
            hasActiveHub: Boolean(revision.hub?.isActive),
          })
        : ["summary", "body", "hub"];
      if (missing.length) return { ok: false, missing };
    }
    await tx.prompt.update({ where: { id: promptId }, data: { visibility } });
    return { ok: true };
  });
}
