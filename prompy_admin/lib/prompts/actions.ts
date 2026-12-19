/**
 * Takedown and restore: form schemas, who may do what, and the fixed messages.
 * Pure, so it is tested without a database. The database repeats every rule
 * (prompy_moderation_archive / _restore); this only keeps the buttons honest.
 */
import { z } from "zod";

import { can } from "../auth/permissions";
import { mayActOnOwn, type StaffRole } from "../auth/roles";

export const REASON_MAX = 500;
const target = z.uuid();

/** The reason is shown to the creator, so it is required. */
export const takedownSchema = z.strictObject({ target, reason: z.string().trim().min(1).max(REASON_MAX), confirm: z.literal("yes") });
/** `takedownVersion` is the version of the takedown the admin was shown; the restore is refused if it changed. */
export const restoreSchema = z.strictObject({ target, takedownVersion: z.string().regex(/^[0-9a-f]{32}$/), confirm: z.literal("yes") });

export type PromptView = { promptId: string; ownerId: string | null; status: string; staffTakedown: boolean; visibility: string; hasLiveVersion: boolean };
export type Available = { takedown: boolean; restore: boolean };

export function availablePromptActions(actor: { userId: string; role: StaffRole | null }, prompt: PromptView): Available {
  const own = prompt.ownerId !== null && prompt.ownerId === actor.userId && !mayActOnOwn(actor.role);
  return {
    takedown: can(actor.role, "prompt.takedown") && !own && prompt.status === "published",
    // Only a staff takedown is restored from here, never an owner's own archive.
    restore: can(actor.role, "prompt.restore") && !own && prompt.status === "archived" && prompt.staffTakedown && prompt.hasLiveVersion && prompt.visibility === "public",
  };
}

export const PROMPT_ERRORS = {
  prompt_reason_required: "A reason is required. The creator sees it.",
} as const;

export const PROMPT_NOTICES = {
  taken_down: "Taken down. It is no longer listed anywhere in the app, and the creator sees your reason.",
  restored: "Restored. It is listed again with its approved version.",
} as const;
