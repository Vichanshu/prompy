import "server-only";

import { db } from "@/lib/db";
import { Prisma } from "@/lib/generated/prisma/client";

import { BULK_MAX, REPORT_PAGE_SIZE, type ReportFilters } from "../reports/rules";

/**
 * Reads for the reports pages (from the three admin views) and the two audited changes
 * (database functions that check the actor, lock the rows, refuse a stale change and
 * write the audit entry). The admin role has no write grant on `report`. Reporter
 * identity is a handle, for staff pages only.
 */
export type QueueGroup = {
  promptId: string; slug: string; title: string | null; promptStatus: string; ownerId: string | null; reports: number; oldest: Date;
  reasons: string[]; firstReportId: string; reportsInPrompt: number;
};
type Row = Record<string, unknown>;

/** Reports in one status grouped by prompt, oldest group first. Each group links to its oldest report. */
/**
 * A reviewer never sees reports about their own prompts (and so never who filed them): every read below
 * takes the viewer and leaves those out. An admin or the superadmin sees them (pass `null`; see `ownReportsScope`).
 */
const notMine = (viewerId: string | null) => (viewerId === null ? Prisma.sql`TRUE` : Prisma.sql`"owner_id" IS DISTINCT FROM ${viewerId}`);

export async function listQueue(f: ReportFilters, viewerId: string | null): Promise<{ rows: QueueGroup[]; more: boolean }> {
  const where: Prisma.Sql[] = [Prisma.sql`"status" = ${f.status}`, notMine(viewerId)];
  if (f.reason) where.push(Prisma.sql`"reason" = ${f.reason}`);
  const rows = await db.$queryRaw<Row[]>`
    SELECT "prompt_id", min("slug") AS "slug", min("prompt_title") AS "title", min("prompt_status") AS "prompt_status", min("owner_id") AS "owner_id",
           count(*)::int AS "reports", min("created_at") AS "oldest", array_agg(DISTINCT "reason" ORDER BY "reason") AS "reasons",
           (array_agg("report_id" ORDER BY "created_at", "report_id"))[1]::text AS "first_report_id", max("prompt_report_count")::int AS "in_prompt"
      FROM "admin_report_queue" WHERE ${Prisma.join(where, " AND ")}
     GROUP BY "prompt_id" ORDER BY min("created_at"), "prompt_id" OFFSET ${f.offset} LIMIT ${REPORT_PAGE_SIZE + 1}`;
  return {
    rows: rows.slice(0, REPORT_PAGE_SIZE).map((r) => ({
      promptId: String(r.prompt_id), slug: String(r.slug), title: (r.title as string | null) ?? null, promptStatus: String(r.prompt_status),
      ownerId: (r.owner_id as string | null) ?? null, reports: Number(r.reports), oldest: r.oldest as Date, reasons: (r.reasons as string[]) ?? [],
      firstReportId: String(r.first_report_id), reportsInPrompt: Number(r.in_prompt),
    })),
    more: rows.length > REPORT_PAGE_SIZE,
  };
}

/** How many reports are in each status for the current reason filter, so every tab shows its count. */
export async function statusCounts(reason: string | null, viewerId: string | null): Promise<Record<string, number>> {
  const where = Prisma.sql`WHERE ${Prisma.join([notMine(viewerId), ...(reason ? [Prisma.sql`"reason" = ${reason}`] : [])], " AND ")}`;
  const rows = await db.$queryRaw<{ status: string; n: number }[]>`SELECT "status", count(*)::int AS n FROM "admin_report_queue" ${where} GROUP BY 1`;
  return Object.fromEntries(rows.map((r) => [r.status, r.n]));
}

export type ReportDetail = {
  reportId: string; promptId: string; slug: string; title: string | null; promptStatus: string; ownerId: string | null; ownerHandle: string | null;
  reason: string; status: string; reporterId: string | null; reporterHandle: string | null; createdAt: Date; handledAt: Date | null; updatedAt: Date;
  details: string; resolutionNote: string | null; handledByHandle: string | null; revisionId: string | null;
  ownerPrompts: number; ownerReports: number; ownerReportsActioned: number; reporterReports: number; reporterDismissed: number;
};
const toDetail = (r: Row): ReportDetail => ({
  reportId: String(r.report_id), promptId: String(r.prompt_id), slug: String(r.slug), title: (r.prompt_title as string | null) ?? null, promptStatus: String(r.prompt_status),
  ownerId: (r.owner_id as string | null) ?? null, ownerHandle: (r.owner_handle as string | null) ?? null, reason: String(r.reason), status: String(r.status),
  reporterId: (r.reporter_id as string | null) ?? null, reporterHandle: (r.reporter_handle as string | null) ?? null, createdAt: r.created_at as Date,
  handledAt: (r.handled_at as Date | null) ?? null, updatedAt: r.updated_at as Date, details: String(r.details ?? ""), resolutionNote: (r.resolution_note as string | null) ?? null,
  handledByHandle: (r.handled_by_handle as string | null) ?? null, revisionId: r.revision_id ? String(r.revision_id) : null,
  ownerPrompts: Number(r.owner_prompts), ownerReports: Number(r.owner_reports), ownerReportsActioned: Number(r.owner_reports_actioned),
  reporterReports: Number(r.reporter_reports), reporterDismissed: Number(r.reporter_dismissed),
});

/** One report, or null when it does not exist or is about the viewer's own prompt. */
export async function getReport(reportId: string, viewerId: string | null): Promise<ReportDetail | null> {
  const rows = await db.$queryRaw<Row[]>`SELECT * FROM "admin_report_detail" WHERE "report_id" = ${reportId}::uuid AND ${notMine(viewerId)}`;
  return rows[0] ? toDetail(rows[0]) : null;
}

export type SiblingReport = { reportId: string; reason: string; status: string; reporterHandle: string | null; createdAt: Date };
/** Other reports on the same prompt, oldest first. */
export async function siblingReports(promptId: string, exceptReportId: string, viewerId: string | null): Promise<SiblingReport[]> {
  const rows = await db.$queryRaw<Row[]>`
    SELECT "report_id", "reason", "status", "reporter_handle", "created_at" FROM "admin_report_queue"
     WHERE "prompt_id" = ${promptId}::uuid AND "report_id" <> ${exceptReportId}::uuid AND ${notMine(viewerId)} ORDER BY "created_at", "report_id" LIMIT 50`;
  return rows.map((r) => ({ reportId: String(r.report_id), reason: String(r.reason), status: String(r.status), reporterHandle: (r.reporter_handle as string | null) ?? null, createdAt: r.created_at as Date }));
}

export type ContentMatch = { promptId: string; slug: string; title: string; status: string; ownerHandle: string | null; createdAt: Date };
/** Other prompts with a version that has the same content hash: possible copies. */
export async function contentMatches(promptId: string): Promise<ContentMatch[]> {
  const rows = await db.$queryRaw<Row[]>`
    SELECT "other_prompt_id", "other_slug", "other_title", "other_status", "other_owner_handle", "other_created_at" FROM "admin_content_matches"
     WHERE "prompt_id" = ${promptId}::uuid ORDER BY "other_created_at", "other_prompt_id" LIMIT 20`;
  return rows.map((r) => ({ promptId: String(r.other_prompt_id), slug: String(r.other_slug), title: String(r.other_title ?? ""), status: String(r.other_status), ownerHandle: (r.other_owner_handle as string | null) ?? null, createdAt: r.other_created_at as Date }));
}

export type ReporterOpen = { reportId: string; slug: string; title: string | null; reason: string; createdAt: Date };
/** One reporter's open reports (at most 50), for the bulk-dismiss confirm page. */
export async function reporterOpenReports(reporterId: string, viewerId: string | null): Promise<{ handle: string | null; reports: ReporterOpen[]; more: boolean }> {
  const rows = await db.$queryRaw<Row[]>`
    SELECT "report_id", "slug", "prompt_title", "reason", "created_at", "reporter_handle" FROM "admin_report_queue"
     WHERE "reporter_id" = ${reporterId} AND "status" = 'open' AND ${notMine(viewerId)} ORDER BY "created_at", "report_id" LIMIT ${BULK_MAX + 1}`;
  return {
    handle: (rows[0]?.reporter_handle as string | null) ?? null,
    reports: rows.slice(0, BULK_MAX).map((r) => ({ reportId: String(r.report_id), slug: String(r.slug), title: (r.prompt_title as string | null) ?? null, reason: String(r.reason), createdAt: r.created_at as Date })),
    more: rows.length > BULK_MAX,
  };
}

/** Dismisses or actions one open report. `expected` is the version the page showed; a stale one is refused in SQL. */
export async function resolveReport(input: { actorId: string; reportId: string; status: "actioned" | "dismissed"; note: string; expected: Date }): Promise<void> {
  await db.$executeRaw`SELECT "prompy_admin_resolve_report"(${input.actorId}, ${input.reportId}::uuid, ${input.status}, ${input.note}, ${input.expected}::timestamptz)`;
}

/** Dismisses the listed open reports from one reporter; returns how many were still open and dismissed. */
export async function bulkDismiss(input: { actorId: string; reporterId: string; note: string; ids: string[] }): Promise<number> {
  const rows = await db.$queryRaw<{ n: number }[]>`SELECT "prompy_admin_bulk_dismiss_reporter"(${input.actorId}, ${input.reporterId}, ${input.note}, ${input.ids}::uuid[]) AS "n"`;
  return Number(rows[0]?.n ?? 0);
}
