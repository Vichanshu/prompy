/**
 * Test records for the "Reviewed" and "Tested" labels (issue #54): the form schema, the
 * date rules and the fixed messages. Pure, so it is tested without a database. The
 * database repeats every rule (`prompy_admin_record_test`); this only keeps the form honest.
 * Records are never edited: a wrong one is corrected by a new record.
 */
import { z } from "zod";

import { mayActOnOwn, type StaffRole } from "../auth/roles";

export const MODEL_MAX = 80;
export const NOTES_MAX = 1000;
export const TEST_OUTCOMES = ["pass", "fail"] as const;
export const OUTCOME_LABEL: Record<(typeof TEST_OUTCOMES)[number], string> = { pass: "Passed", fail: "Failed" };

/** The day (UTC) as YYYY-MM-DD. */
export const dayText = (date: Date): string => date.toISOString().slice(0, 10);

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** A real calendar day in YYYY-MM-DD form (2026-02-30 is not one). */
export function isRealDay(value: string): boolean {
  if (!DAY.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && dayText(date) === value;
}
/** True when the day is after today in UTC. Compared as text, which sorts the same as dates. */
export const isFutureDay = (value: string, now: Date): boolean => value > dayText(now);

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;
// eslint-disable-next-line no-control-regex
const NOTES_CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

const model = z.string().trim().min(1).max(MODEL_MAX).refine((text) => !CONTROL.test(text), "no control characters");
const notes = z.string().max(NOTES_MAX + 200).transform((text) => text.trim()).pipe(z.string().max(NOTES_MAX).refine((text) => !NOTES_CONTROL.test(text), "no control characters"));

/**
 * The tester is never a field: the database takes the signed-in staff member. `back` and
 * `promptId` only choose where the person lands afterwards; they are not trusted for any write.
 */
export const recordTestSchema = z.strictObject({
  target: z.uuid(),
  /** The submission time the page showed. A version withdrawn and submitted again since is refused as stale. */
  submittedAt: z.iso.datetime(),
  model,
  testedOn: z.string().refine(isRealDay, "a real day"),
  outcome: z.enum(TEST_OUTCOMES),
  notes: notes.optional().default(""),
  back: z.enum(["prompt", "review"]),
  promptId: z.uuid().optional(),
});

export const TEST_ERRORS = {
  test_not_found: "That version no longer exists.",
  test_state: "Only a version that is waiting for review or approved can be tested.",
  test_stale: "This version was withdrawn and submitted again since you opened the page, so your result may be about different text. The page has been reloaded; check it and record again.",
  test_self: "This is your own prompt. Another reviewer or an admin has to record its tests.",
  test_model: `Give the model that was tested: 1 to ${MODEL_MAX} characters.`,
  test_outcome: "Choose Passed or Failed.",
  test_date: "Choose a real day, not before the version was created.",
  test_future: "The test day cannot be in the future.",
  test_notes: `Notes can be at most ${NOTES_MAX} characters.`,
} as const;
export type TestErrorKey = keyof typeof TEST_ERRORS;

const CODES: [string, TestErrorKey][] = [
  ["prompy_test_not_found", "test_not_found"],
  ["prompy_test_state", "test_state"],
  ["prompy_test_stale", "test_stale"],
  ["prompy_test_self", "test_self"],
  ["prompy_test_model", "test_model"],
  ["prompy_test_outcome", "test_outcome"],
  ["prompy_test_date", "test_date"],
  ["prompy_test_future", "test_future"],
  ["prompy_test_notes", "test_notes"],
];

/** Maps a database error to a fixed key, or null when it is not a test-record error. */
export function testErrorKey(error: unknown): TestErrorKey | null {
  const text = error instanceof Error ? error.message : String(error);
  for (const [code, key] of CODES) if (text.includes(code)) return key;
  return null;
}

export const TEST_NOTICES = { test_recorded: "Test recorded. It cannot be edited; record another to correct it." } as const;

/** A record counts only while the version is still the submission it was recorded for. */
export const recordNote = (isCurrent: boolean): string => (isCurrent ? "" : " (an earlier submission, no longer counts)");

/** Who sees the form: staff who may record, and not on their own prompt unless an admin. */
export const canRecordTest = (mayRecord: boolean, ownerId: string | null, actorUserId: string, role?: StaffRole | null): boolean =>
  mayRecord && !(ownerId !== null && ownerId === actorUserId && !mayActOnOwn(role));

/** A version can be tested only while it waits for review or is approved. */
export const testableState = (state: string): boolean => state === "submitted" || state === "approved";

export type Labels = { reviewed: boolean; tested: boolean };
/** The words shown beside a version. "Not tested" is plain text, never a warning colour. */
export const labelText = (labels: Labels): string => [labels.reviewed ? "Reviewed" : "Not reviewed", labels.tested ? "Tested" : "Not tested"].join(" · ");
