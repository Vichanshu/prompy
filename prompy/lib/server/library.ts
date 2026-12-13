import "server-only";
import { db } from "@/lib/db";
import { Prisma } from "@/lib/generated/prisma/client";
import { encodeCursor, type LibraryCursor } from "@/lib/library/query";
import { missingForReady } from "@/lib/library/readiness";
import type { LibraryCounts, LibraryItem, LibraryPage, LibraryScope, MissingField } from "@/lib/library/types";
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

const SCOPE_WHERE: Record<LibraryScope, Prisma.PromptWhereInput> = {
  private: { visibility: "private", status: "draft" },
  ready: { visibility: "public", status: "draft" },
  published: { visibility: "public", status: "published" },
};

const revisionSelect = {
  title: true,
  summary: true,
  hub: { select: { name: true, isActive: true } },
  // Only whether a body exists: the prompt text is never read for a list.
  body: { select: { revisionId: true } },
} satisfies Prisma.PromptRevisionSelect;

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
    select: {
      id: true,
      slug: true,
      type: true,
      access: true,
      updatedAt: true,
      publishedRevision: { select: revisionSelect },
      revisions: {
        where: { state: { in: [...EDITABLE_REVISION_STATES] } },
        orderBy: { version: "desc" },
        take: 1,
        select: revisionSelect,
      },
    },
  });

  const page = rows.slice(0, limit);
  const items: LibraryItem[] = page.map((row) => {
    const revision = scope === "published" ? row.publishedRevision : (row.revisions[0] ?? null);
    return {
      id: row.id,
      slug: row.slug,
      title: revision?.title ?? "Untitled prompt",
      type: row.type,
      access: row.access,
      hub: revision?.hub?.name ?? null,
      updatedAt: row.updatedAt.toISOString(),
      missing:
        scope === "published" || !revision
          ? []
          : missingForReady({
              summary: revision.summary,
              hasBody: Boolean(revision.body),
              hasActiveHub: Boolean(revision.hub?.isActive),
            }),
    };
  });
  const last = page.at(-1);
  return {
    items,
    nextCursor: rows.length > limit && last ? encodeCursor({ updatedAt: last.updatedAt, id: last.id }) : null,
  };
}

/** How many prompts the owner has in each list, for the tab badges. */
export async function countLibrary(ownerId: string): Promise<LibraryCounts> {
  const [priv, ready, published] = await Promise.all(
    (["private", "ready", "published"] as const).map((scope) =>
      db.prompt.count({ where: { ownerId, ...SCOPE_WHERE[scope] } }),
    ),
  );
  return { private: priv, ready, published };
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
