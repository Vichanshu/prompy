/**
 * The three review decisions, as form schemas and the messages for the
 * errors the database functions raise. Notes are capped at 2,000 characters
 * here and in the database, so neither side accepts more than the other.
 */
import { z } from "zod";

export const NOTE_MAX = 2000;

const revisionId = z.uuid();
const note = z.string().max(NOTE_MAX);
/** The submission time the reviewer's page showed; a version submitted again since is refused as stale. */
const submittedAt = z.iso.datetime();

export const approveSchema = z.strictObject({ revisionId, submittedAt, note: note.optional().default("") });

export const requestChangesSchema = z.strictObject({
  revisionId,
  submittedAt,
  note,
  internalNote: note.optional().default(""),
});

/** Rejecting is final, so the form must also carry the confirmation. */
export const rejectSchema = z.strictObject({
  revisionId,
  submittedAt,
  note,
  internalNote: note.optional().default(""),
  confirm: z.literal("yes"),
});

export const isBlank = (text: string): boolean => text.trim() === "";

/** Notes go to the database trimmed; an empty optional note is sent as null. */
export const cleanNote = (text: string): string | null => {
  const trimmed = text.trim();
  return trimmed === "" ? null : trimmed;
};

export const REVIEW_ERRORS = {
  review_stale: "This was already decided or changed. The page has been reloaded.",
  review_self: "This is your own prompt. Another reviewer or an admin has to decide it.",
  review_not_staff: "Your account is not allowed to review.",
  review_not_found: "That version no longer exists.",
  review_note_required: "A note to the author is required.",
  review_note_too_long: `Notes can be at most ${NOTE_MAX} characters.`,
} as const;
export type ReviewErrorKey = keyof typeof REVIEW_ERRORS;

const CODES: [string, ReviewErrorKey][] = [
  ["prompy_review_stale", "review_stale"],
  ["prompy_review_self", "review_self"],
  ["prompy_review_not_staff", "review_not_staff"],
  ["prompy_review_not_found", "review_not_found"],
  ["prompy_review_note_required", "review_note_required"],
  ["prompy_review_note_too_long", "review_note_too_long"],
];

/** Maps a database error to a fixed key, or null when it is not a review error. */
export function reviewErrorKey(error: unknown): ReviewErrorKey | null {
  const text = error instanceof Error ? error.message : String(error);
  for (const [code, key] of CODES) if (text.includes(code)) return key;
  return null;
}

export const DECISION_NOTICES = {
  approved: "Approved and published.",
  approved_archived: "Approved. The prompt is archived by its owner, so it stays unlisted until they restore it.",
  changes_requested: "Sent back to the author with your note.",
  rejected: "Rejected. The author sees your note.",
} as const;

/** Messages for failures any admin action can return, so a refused decision is never silent. */
export const GENERIC_ERRORS = {
  forbidden: "You do not have permission to do that.",
  wrong_origin: "That request did not come from this site.",
  invalid_input: "Check the form and try again.",
  rate_limited: "Too many changes in a short time. Wait a minute and try again. Nothing was decided.",
  failed: "That did not work. Nothing was decided. Try again.",
} as const;

const SHOWN_ERRORS: Record<string, string> = { ...GENERIC_ERRORS, ...REVIEW_ERRORS };

/** Looks a message up by a value from the address; only the fixed keys above match (never inherited ones like __proto__). */
export function messageFor(key: unknown, messages: Record<string, string> = SHOWN_ERRORS): string | undefined {
  return typeof key === "string" && Object.hasOwn(messages, key) ? messages[key] : undefined;
}

/** The notice for an approval: an owner-archived prompt is approved but not published. */
export const approvalNotice = (status: string): keyof typeof DECISION_NOTICES => (status === "archived" ? "approved_archived" : "approved");
