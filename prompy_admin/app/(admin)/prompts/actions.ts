"use server";

import { redirect } from "next/navigation";

import { ActionError, type ActionResult } from "@/lib/server/action-core";
import { adminFormAction, finish } from "@/lib/server/admin-action";
import { restorePrompt, takedownPrompt } from "@/lib/server/prompts";
import { PROMPT_ERRORS, restoreSchema, takedownSchema, type PROMPT_NOTICES } from "@/lib/prompts/actions";

/**
 * Takedown (reviewers and admins) and restore (admins only), each with a fresh
 * emailed code. Each goes through adminFormAction, then calls the existing
 * audited database function, which checks the actor and the rules again. The
 * actor is always the signed-in person, never a form field.
 */
const takedown = adminFormAction({
  permission: "prompt.takedown",
  schema: takedownSchema,
  async handler({ target, reason }, actor) {
    if (reason.trim() === "") throw new ActionError("prompt_reason_required", PROMPT_ERRORS.prompt_reason_required);
    await takedownPrompt({ promptId: target, actorId: actor.prompyUserId, reason: reason.trim() });
  },
});

const restore = adminFormAction({
  permission: "prompt.restore",
  schema: restoreSchema,
  handler: ({ target, takedownVersion }, actor) => restorePrompt({ promptId: target, actorId: actor.prompyUserId, takedownVersion }),
});

const idOf = (formData: FormData) => {
  const id = formData.get("target");
  return typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id) ? id : null;
};

/** Done: back to the prompt's page with a notice. Refused: back to the confirm page with the reason. */
function finishAt(result: ActionResult<unknown>, formData: FormData, action: "takedown" | "restore", notice: keyof typeof PROMPT_NOTICES): never {
  const id = idOf(formData);
  if (!id) redirect("/prompts");
  if (result.ok) redirect(`/prompts/${id}?notice=${notice}`);
  if (result.code === "review_stale") redirect(`/prompts/${id}?error=review_stale`);
  return finish(result, `/prompts/${id}/${action}`, notice);
}

export async function takedownAction(formData: FormData): Promise<void> {
  finishAt(await takedown(formData), formData, "takedown", "taken_down");
}
export async function restoreAction(formData: FormData): Promise<void> {
  finishAt(await restore(formData), formData, "restore", "restored");
}
