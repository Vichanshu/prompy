import { isPromptId } from "@/lib/library/query";

/** Mirrors the Postgres `report_reason` enum. */
export const REPORT_REASONS = [
  "broken",
  "misleading",
  "copied",
  "unsafe",
  "spam",
  "other",
] as const;

export type ReportReason = (typeof REPORT_REASONS)[number];

export const REPORT_REASON_META: Record<ReportReason, { label: string; hint: string }> = {
  broken: {
    label: "Broken prompt or example",
    hint: "The prompt does not work as described or the example output is broken.",
  },
  misleading: {
    label: "Inaccurate or misleading",
    hint: "The title, description, preview or pricing misrepresents what the prompt does.",
  },
  copied: {
    label: "Copied or plagiarized content",
    hint: "This listing copies another creator's work without permission or attribution.",
  },
  unsafe: {
    label: "Unsafe or harmful content",
    hint: "The prompt encourages harmful, illegal or abusive output.",
  },
  spam: {
    label: "Spam or low-effort listing",
    hint: "Promotional filler, nonsense text or repeated duplicate listings.",
  },
  other: {
    label: "Other issue",
    hint: "Another problem moderators should review.",
  },
};

export const REPORT_DETAILS_MIN = 10;
export const REPORT_DETAILS_MAX = 2000;
/** UTF-8 worst-case for 2,000 chars (~8 KB) plus JSON envelope. */
export const REPORT_MAX_BODY_BYTES = 16_384;

/** Rolling 24-hour window anchored to the user's first report in that window. */
export const REPORT_WINDOW_SECONDS = 24 * 60 * 60;
export const REPORTS_PER_DAY = 10;
export const REPORTS_PER_PROMPT_PER_DAY = 2;

/** The limits are admin settings (issue #136), so the messages take the number in force. */
export const rateLimitedDayMessage = (limit: number) =>
  `You have reached the limit of ${limit} reports in 24 hours. Try again 24 hours after your first report in this window.`;
export const rateLimitedPromptMessage = (limit: number) =>
  `You have reached the limit of ${limit} ${limit === 1 ? "report" : "reports"} for this listing in 24 hours. Try again later.`;

export const REPORT_MESSAGES = {
  invalidPayload: "Send a valid report request.",
  unknownField: "Unexpected field in report request.",
  invalidPrompt: "That listing cannot be reported.",
  invalidRevision: "Reload the page and try reporting this listing again.",
  staleRevision: "This listing was updated while you were viewing it. Reload the page and submit your report again.",
  invalidReason: "Choose a valid reason for this report.",
  detailsRequired: `Describe the issue in at least ${REPORT_DETAILS_MIN} characters.`,
  detailsTooLong: `Details must be ${REPORT_DETAILS_MAX.toLocaleString("en-US")} characters or fewer.`,
  notFound: "That listing could not be found.",
  ownPrompt: "You cannot report your own listing.",
  alreadyOpen: "You already have an open report on this listing.",
  rateLimitedDay: rateLimitedDayMessage(REPORTS_PER_DAY),
  rateLimitedPrompt: rateLimitedPromptMessage(REPORTS_PER_PROMPT_PER_DAY),
  submitted: "Report submitted. Moderators will review this listing.",
  alreadyReportedNote: "You have an open report on this listing. Moderators will review it.",
} as const;

const ALLOWED_KEYS = new Set(["promptId", "revisionId", "reason", "details"]);
const REASON_SET = new Set<string>(REPORT_REASONS);

/** Counts Unicode code points to match Postgres `char_length()`. */
export function unicodeLength(value: string): number {
  return Array.from(value).length;
}

export type ValidReportInput = {
  promptId: string;
  revisionId: string;
  reason: ReportReason;
  details: string;
};

export type ReportValidationResult =
  | { ok: true; data: ValidReportInput }
  | { ok: false; error: string };

/** Shared client and server validator for filing a prompt report. */
export function validateReportInput(raw: unknown): ReportValidationResult {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: REPORT_MESSAGES.invalidPayload };
  }

  const record = raw as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!ALLOWED_KEYS.has(key)) {
      return { ok: false, error: REPORT_MESSAGES.unknownField };
    }
  }

  if (!isPromptId(record.promptId)) {
    return { ok: false, error: REPORT_MESSAGES.invalidPrompt };
  }

  if (!isPromptId(record.revisionId)) {
    return { ok: false, error: REPORT_MESSAGES.invalidRevision };
  }

  if (typeof record.reason !== "string" || !REASON_SET.has(record.reason)) {
    return { ok: false, error: REPORT_MESSAGES.invalidReason };
  }

  if (typeof record.details !== "string") {
    return { ok: false, error: REPORT_MESSAGES.detailsRequired };
  }

  const details = record.details.trim();
  const length = unicodeLength(details);
  if (length < REPORT_DETAILS_MIN) {
    return { ok: false, error: REPORT_MESSAGES.detailsRequired };
  }
  if (length > REPORT_DETAILS_MAX) {
    return { ok: false, error: REPORT_MESSAGES.detailsTooLong };
  }

  return {
    ok: true,
    data: {
      promptId: record.promptId.toLowerCase(),
      revisionId: record.revisionId.toLowerCase(),
      reason: record.reason as ReportReason,
      details,
    },
  };
}
