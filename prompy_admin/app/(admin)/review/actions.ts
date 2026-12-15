"use server";

import { redirect } from "next/navigation";

import { adminFormAction, finish } from "@/lib/server/admin-action";
import { ActionError, type ActionResult } from "@/lib/server/action-core";
import { approveRevision, rejectRevision, requestChanges } from "@/lib/server/review";
import { approvalNotice, approveSchema, cleanNote, DECISION_NOTICES, isBlank, rejectSchema, requestChangesSchema, REVIEW_ERRORS } from "@/lib/review/decision";

/**
 * The three review decisions. Each runs through adminFormAction (origin,
 * session and role, `review.decide`, input, write limit), then calls one
 * database function, which checks the reviewer again, refuses the prompt's own
 * owner and a version that is no longer waiting, and writes the audit entry.
 * The reviewer is always the signed-in person, never a form field.
 */
const approve = adminFormAction({
  permission: "review.decide",
  schema: approveSchema,
  handler: ({ revisionId, note, submittedAt }, actor) =>
    approveRevision({ revisionId, reviewerId: actor.prompyUserId, note: cleanNote(note), submittedAt: new Date(submittedAt) }),
});

const askForChanges = adminFormAction({
  permission: "review.decide",
  schema: requestChangesSchema,
  async handler({ revisionId, note, internalNote, submittedAt }, actor) {
    if (isBlank(note)) throw new ActionError("review_note_required", REVIEW_ERRORS.review_note_required);
    await requestChanges({ revisionId, reviewerId: actor.prompyUserId, note: note.trim(), internalNote: cleanNote(internalNote), submittedAt: new Date(submittedAt) });
  },
});

const reject = adminFormAction({
  permission: "review.decide",
  schema: rejectSchema,
  async handler({ revisionId, note, internalNote, submittedAt }, actor) {
    if (isBlank(note)) throw new ActionError("review_note_required", REVIEW_ERRORS.review_note_required);
    await rejectRevision({ revisionId, reviewerId: actor.prompyUserId, note: note.trim(), internalNote: cleanNote(internalNote), submittedAt: new Date(submittedAt) });
  },
});

const pageOf = (formData: FormData) => {
  const id = formData.get("revisionId");
  return typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id) ? `/review/${id}` : "/review";
};

/** A refused decision returns to the version's page (it reloads with the reason); a done one goes back to the queue. */
function done(result: ActionResult<unknown>, formData: FormData, notice: keyof typeof DECISION_NOTICES): never {
  if (!result.ok && result.code === "review_stale") redirect(`${pageOf(formData)}?error=review_stale`);
  if (result.ok) redirect(`/review?notice=${notice}`);
  return finish(result, pageOf(formData), notice);
}

export async function approveAction(formData: FormData): Promise<void> {
  const result = await approve(formData);
  done(result, formData, result.ok ? approvalNotice(result.data) : "approved");
}

export async function requestChangesAction(formData: FormData): Promise<void> {
  done(await askForChanges(formData), formData, "changes_requested");
}

export async function rejectAction(formData: FormData): Promise<void> {
  done(await reject(formData), formData, "rejected");
}
