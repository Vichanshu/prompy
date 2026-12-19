/**
 * Withdrawal screens (issue #93): statuses, form schemas and fixed messages.
 * Pure. The database functions repeat every rule; this keeps the pages honest.
 */
import { z } from "zod";

export const WITHDRAWAL_PAGE_SIZE = 50;
export const WITHDRAWAL_STATUSES = ["requested", "approved", "paid", "rejected"] as const;
export type WithdrawalStatus = (typeof WITHDRAWAL_STATUSES)[number];
export const WITHDRAWAL_STATUS_LABEL: Record<WithdrawalStatus, string> = {
  requested: "Requested", approved: "Approved", paid: "Paid", rejected: "Rejected",
};

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);
export const parseStatus = (value: string | string[] | undefined): WithdrawalStatus =>
  (WITHDRAWAL_STATUSES as readonly string[]).includes(first(value) ?? "") ? (first(value) as WithdrawalStatus) : "requested";
export const parseOffset = (value: string | string[] | undefined): number => {
  const offset = Number(first(value));
  return Number.isInteger(offset) && offset > 0 && offset < 1_000_000 ? offset : 0;
};

export const isWithdrawalId = (value: string): boolean => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

/** What a person typed, kept while they confirm an emailed code. */
export const DRAFT_COOKIE = "withdrawal_draft";
const draftSchema = z.strictObject({ id: z.uuid(), reference: z.string().max(64).optional(), reason: z.string().max(500).optional() });
export function readDraft(value: string | undefined, id: string): { reference?: string; reason?: string } {
  try {
    const parsed = draftSchema.safeParse(JSON.parse(value ?? ""));
    return parsed.success && parsed.data.id === id ? parsed.data : {};
  } catch {
    return {};
  }
}

/** `expected` is the request's `updated_at` the page showed. */
const base = { target: z.uuid(), expected: z.iso.datetime(), confirm: z.literal("yes") };
export const approveSchema = z.strictObject(base);
/** `unsent` is asked for once approved: rejecting returns the money, so none may have been sent. */
export const rejectSchema = z.strictObject({ ...base, reason: z.string().trim().min(3).max(500), unsent: z.literal("yes").optional() });
export const paySchema = z.strictObject({ ...base, reference: z.string().trim().regex(/^[A-Za-z0-9._/-]{6,64}$/) });

export const WITHDRAWAL_ERRORS = {
  withdrawal_stale: "This request changed since you opened it. The page has been reloaded.",
  withdrawal_not_found: "That request no longer exists.",
  withdrawal_state: "That step is not possible for this request any more.",
  withdrawal_reason: "Give a reason of 3 to 500 characters.",
  withdrawal_reference: "Enter the transfer reference: 6 to 64 letters, digits, dots, dashes or slashes.",
  withdrawal_reference_used: "That transfer reference was already used for another request.",
} as const;
export type WithdrawalErrorKey = keyof typeof WITHDRAWAL_ERRORS;

/** Longest code first, so "reference_used" is not read as "reference". */
const KEYS = (Object.keys(WITHDRAWAL_ERRORS) as WithdrawalErrorKey[]).sort((a, b) => b.length - a.length);

export function withdrawalErrorKey(error: unknown): WithdrawalErrorKey | null {
  const text = error instanceof Error ? error.message : String(error);
  return KEYS.find((key) => text.includes(`prompy_${key}`)) ?? null;
}

export const WITHDRAWAL_NOTICES = {
  approved: "Approved. Send the money, then record the transfer reference.",
  rejected: "Rejected. The amount is back in the creator's earnings.",
  paid: "Marked as paid.",
} as const;
