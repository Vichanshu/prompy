import "server-only";
import type { Prisma } from "@/lib/generated/prisma/client";
import { isPromptId } from "@/lib/library/query";
import { HttpError } from "./http-error";

/**
 * Locks one prompt row for the rest of the transaction, but only if the caller
 * owns it. Edit, delete and visibility changes all take this lock first, so
 * they run one at a time per prompt and each re-reads the prompt it just
 * locked. A missing or foreign prompt is the same 404.
 */
export async function lockOwnedPrompt(tx: Prisma.TransactionClient, ownerId: string, promptId: string) {
  // Not a UUID means nobody's prompt (and would be a database error): same 404.
  if (!isPromptId(promptId)) throw new HttpError(404, "Prompt not found.");
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "prompt" WHERE "id" = ${promptId}::uuid AND "owner_id" = ${ownerId} FOR UPDATE`;
  if (!rows.length) throw new HttpError(404, "Prompt not found.");
}
