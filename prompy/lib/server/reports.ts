import "server-only";
import { db } from "@/lib/db";
import { Prisma } from "@/lib/generated/prisma/client";
import { isActivelyBanned } from "@/lib/profiles/links";
import { listingSelect } from "@/lib/prompt-detail/serialize";
import { canReportPrompt } from "@/lib/reports/eligibility";
import {
  REPORT_MESSAGES,
  REPORT_WINDOW_SECONDS,
  rateLimitedDayMessage,
  rateLimitedPromptMessage,
  validateReportInput,
} from "@/lib/reports/validation";
import { HttpError } from "./http-error";
import { decidePromptAccess } from "./prompt-access";
import { addToAnchoredWindow } from "./rate-limit";
import { getSettings } from "./settings";

/**
 * Prompt reporting (issue 17).
 *
 * - Reporter identity always comes from the verified session.
 * - revisionId is validated against the approved revision currently shown to
 *   the viewer, so an update going live mid-session cannot attribute a report
 *   to the wrong version (412 asks the viewer to reload).
 * - Unknown, private, draft, staff-taken-down, hidden-sample and banned-creator
 *   prompts all return the same 404 so existence is never revealed.
 * - Rolling 24-hour limits (10 reports per user, 2 per same prompt) are
 *   anchored to the first report in the window (timezone-independent) and
 *   committed atomically with the report row. Duplicate open reports return
 *   409 before either quota rejection and consume no quota.
 * - Reporter details are never logged or returned to prompt owners.
 */

export type FiledReport = {
  id: string;
  status: "open";
  createdAt: string;
};

function isUniqueOpenConflict(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    return true;
  }
  return error instanceof Error && error.message.includes("report_one_open_idx");
}

function mapTriggerError(error: unknown): HttpError | null {
  if (!(error instanceof Error)) return null;
  if (error.message.includes("prompy_report_own_prompt")) {
    return new HttpError(403, REPORT_MESSAGES.ownPrompt);
  }
  if (error.message.includes("prompy_report_not_allowed")) {
    return new HttpError(404, REPORT_MESSAGES.notFound);
  }
  if (error.message.includes("prompy_report_details_required")) {
    return new HttpError(400, REPORT_MESSAGES.detailsRequired);
  }
  return null;
}

/** Whether the viewer already has an open report on this prompt. */
export async function hasOpenReport(viewerId: string | null, promptId: string): Promise<boolean> {
  if (!viewerId) return false;
  const row = await db.report.findFirst({
    where: { reporterId: viewerId, promptId, status: "open" },
    select: { id: true },
  });
  return row !== null;
}

/** Files a new open report for the signed-in user. */
export async function filePromptReport(userId: string, rawInput: unknown): Promise<FiledReport> {
  const parsed = validateReportInput(rawInput);
  if (!parsed.ok) throw new HttpError(400, parsed.error);
  const { promptId, revisionId, reason, details } = parsed.data;

  const listing = await db.prompt.findUnique({ where: { id: promptId }, select: listingSelect });
  if (!listing) throw new HttpError(404, REPORT_MESSAGES.notFound);

  const access = await decidePromptAccess(listing, userId);
  if (!access) throw new HttpError(404, REPORT_MESSAGES.notFound);
  if (access.isOwner) throw new HttpError(403, REPORT_MESSAGES.ownPrompt);

  const ownerBanned = listing.owner !== null && isActivelyBanned(listing.owner);
  if (!canReportPrompt({ ...access, ownerBanned })) throw new HttpError(404, REPORT_MESSAGES.notFound);
  if (revisionId !== access.revisionId.toLowerCase()) {
    throw new HttpError(412, REPORT_MESSAGES.staleRevision);
  }

  // The admins' current limits, read before the transaction (cached up to a minute).
  const limits = await getSettings();
  try {
    const created = await db.$transaction(async (tx) => {
      // Fixed lock order: user daily counter -> open-report check -> per-prompt counter -> report insert.
      const userWindow = await addToAnchoredWindow(`reports:user:${userId}`, REPORT_WINDOW_SECONDS, 1, tx);

      const existingOpen = await tx.report.findFirst({
        where: { reporterId: userId, promptId: listing.id, status: "open" },
        select: { id: true },
      });
      if (existingOpen) {
        throw new HttpError(409, REPORT_MESSAGES.alreadyOpen);
      }

      if (userWindow.count > limits.reports_per_day) {
        throw new HttpError(429, rateLimitedDayMessage(limits.reports_per_day));
      }

      const promptWindow = await addToAnchoredWindow(
        `reports:prompt:${userId}:${listing.id}`,
        REPORT_WINDOW_SECONDS,
        1,
        tx,
      );
      if (promptWindow.count > limits.reports_per_prompt_per_day) {
        throw new HttpError(429, rateLimitedPromptMessage(limits.reports_per_prompt_per_day));
      }

      return tx.report.create({
        data: {
          promptId: listing.id,
          revisionId: access.revisionId,
          reporterId: userId,
          reason,
          details,
        },
        select: { id: true, createdAt: true },
      });
    });

    return {
      id: created.id,
      status: "open",
      createdAt: created.createdAt.toISOString(),
    };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    if (isUniqueOpenConflict(error)) throw new HttpError(409, REPORT_MESSAGES.alreadyOpen);
    const mapped = mapTriggerError(error);
    if (mapped) throw mapped;
    throw error;
  }
}
