/**
 * The reports queue (issue #53): statuses, reasons, filters, form schemas and the fixed
 * messages. Pure, so it is tested without a database. The database repeats every rule
 * (`prompy_admin_resolve_report`, `prompy_admin_bulk_dismiss_reporter`); this only keeps
 * the pages honest.
 */
import { z } from "zod";

import { mayActOnOwn, type StaffRole } from "../auth/roles";

export const REPORT_PAGE_SIZE = 50;
export const NOTE_MAX = 2000;
export const BULK_MAX = 50;

export const REPORT_STATUSES = ["open", "actioned", "dismissed"] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];
export const STATUS_LABEL: Record<ReportStatus, string> = { open: "Open", actioned: "Actioned", dismissed: "Dismissed" };

export const REPORT_REASONS = ["broken", "misleading", "copied", "unsafe", "spam", "other"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
export const REASON_LABEL: Record<ReportReason, string> = {
  broken: "Broken", misleading: "Misleading", copied: "Copied", unsafe: "Unsafe", spam: "Spam", other: "Other",
};

/** A reason or status label from a stored value; an unknown value is shown as is, never hidden. */
export const reasonLabel = (reason: string): string => (Object.hasOwn(REASON_LABEL, reason) ? REASON_LABEL[reason as ReportReason] : reason);

export type ReportFilters = { status: ReportStatus; reason: ReportReason | null; offset: number };

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/** Anything unexpected falls back to the default (open, any reason, first page); it is never an error. */
export function parseReportFilters(params: Record<string, string | string[] | undefined>): ReportFilters {
  const status = first(params.status);
  const reason = first(params.reason);
  const offset = Number(first(params.offset));
  return {
    status: (REPORT_STATUSES as readonly string[]).includes(status ?? "") ? (status as ReportStatus) : "open",
    reason: (REPORT_REASONS as readonly string[]).includes(reason ?? "") ? (reason as ReportReason) : null,
    offset: Number.isInteger(offset) && offset > 0 && offset < 1_000_000 ? offset : 0,
  };
}

export function reportQuery(filters: ReportFilters, offset = filters.offset): string {
  const query = new URLSearchParams();
  if (filters.status !== "open") query.set("status", filters.status);
  if (filters.reason) query.set("reason", filters.reason);
  if (offset > 0) query.set("offset", String(offset));
  const text = query.toString();
  return text ? `?${text}` : "";
}

const UUID = z.uuid();
const note = z.string().trim().min(1).max(NOTE_MAX);
/** `expected` is the report's version (its `updated_at`) the page showed; a report changed since is refused as stale. */
export const resolveSchema = z.strictObject({ target: UUID, status: z.enum(["actioned", "dismissed"]), note, expected: z.iso.datetime() });

/** The ids the confirm page listed, as one comma-separated field: 1 to 50 report ids. */
const idList = z.string().regex(/^[0-9a-f-]{36}(,[0-9a-f-]{36}){0,49}$/i).transform((text) => text.split(","));
export const bulkDismissSchema = z.strictObject({
  reporter: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  note,
  ids: idList.pipe(z.array(UUID).min(1).max(BULK_MAX)),
  confirm: z.literal("yes"),
});

export const isReporterId = (value: string): boolean => /^[A-Za-z0-9_-]{1,64}$/.test(value);
export const isReportId = (value: string): boolean => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

export const REPORT_ERRORS = {
  report_stale: "This report was already handled or changed. The page has been reloaded.",
  report_not_found: "That report no longer exists.",
  report_self: "This is about your own prompt or account. Another reviewer or an admin has to handle it.",
  report_note_required: "A resolution note is required.",
  report_note_too_long: `Notes can be at most ${NOTE_MAX} characters.`,
  report_status: "Choose Action or Dismiss.",
  report_bulk_size: `Choose between 1 and ${BULK_MAX} reports.`,
} as const;
export type ReportErrorKey = keyof typeof REPORT_ERRORS;

const CODES: [string, ReportErrorKey][] = [
  ["prompy_report_stale", "report_stale"],
  ["prompy_report_not_found", "report_not_found"],
  ["prompy_report_self", "report_self"],
  ["prompy_report_note_required", "report_note_required"],
  ["prompy_report_note_too_long", "report_note_too_long"],
  ["prompy_report_status", "report_status"],
  ["prompy_report_bulk_size", "report_bulk_size"],
];

/** Maps a database error to a fixed key, or null when it is not a report error. */
export function reportErrorKey(error: unknown): ReportErrorKey | null {
  const text = error instanceof Error ? error.message : String(error);
  for (const [code, key] of CODES) if (text.includes(code)) return key;
  return null;
}

export const REPORT_NOTICES = {
  actioned: "Marked as actioned. It now shows under Actioned.",
  dismissed: "Dismissed. It now shows under Dismissed.",
  bulk_dismissed: "Dismissed. Those reports now show under Dismissed.",
  bulk_partial: "Some of those reports were already handled by someone else, so only the ones still open were dismissed. The rest were left as they were.",
  bulk_none: "Nothing was dismissed: those reports were already handled by someone else.",
} as const;

/** Which notice a bulk dismiss earns, from how many were asked for and how many were still open and changed. */
export const bulkNotice = (requested: number, changed: number): keyof typeof REPORT_NOTICES => (changed <= 0 ? "bulk_none" : changed < requested ? "bulk_partial" : "bulk_dismissed");

/** What the report page offers: only an open report can be resolved, and not by the prompt's own owner unless an admin. */
export function canResolve(report: { status: string; ownerId: string | null }, actorUserId: string, role?: StaffRole | null): boolean {
  return report.status === "open" && !(report.ownerId !== null && report.ownerId === actorUserId && !mayActOnOwn(role));
}
