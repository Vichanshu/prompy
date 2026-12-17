import "server-only";

import { db } from "@/lib/db";
import { Prisma } from "@/lib/generated/prisma/client";

import { likePattern, PROMPT_PAGE_SIZE, type PromptCursor, type PromptFilters } from "../prompts/filters";

/**
 * Reads for the prompt directory and the prompt page, only from the admin
 * views: never prompt text (that stays on the audited review page) and never an
 * email. Search text is a bound parameter with its wildcards escaped; it is
 * never logged.
 */
export type PromptRow = {
  promptId: string; slug: string; title: string | null; ownerId: string | null; ownerHandle: string | null; status: string;
  staffTakedown: boolean; archiveReason: string | null; visibility: string; access: string; priceMinor: number | null; currency: string | null;
  starCount: number; isSeed: boolean; hubName: string | null; publishedAt: Date | null; createdAt: Date; publishedRevisionId: string | null;
  latestVersion: number | null; latestState: string | null; type: string; ownerBanned: boolean;
};

type Sql = Record<string, unknown>;
const toPrompt = (r: Sql): PromptRow => ({
  promptId: r.prompt_id as string, slug: r.slug as string, title: (r.title as string | null) ?? null, ownerId: (r.owner_id as string | null) ?? null,
  ownerHandle: (r.owner_handle as string | null) ?? null, status: r.status as string, staffTakedown: r.archived_by_staff as boolean,
  archiveReason: (r.archive_reason as string | null) ?? null, visibility: r.visibility as string, access: r.access as string,
  priceMinor: (r.price_minor as number | null) ?? null, currency: (r.currency as string | null) ?? null, starCount: r.star_count as number,
  isSeed: r.is_seed as boolean, hubName: (r.hub_name as string | null) ?? null, publishedAt: (r.published_at as Date | null) ?? null,
  createdAt: r.created_at as Date, publishedRevisionId: (r.published_revision_id as string | null) ?? null,
  latestVersion: (r.latest_version as number | null) ?? null, latestState: (r.latest_state as string | null) ?? null,
  type: r.type as string, ownerBanned: (r.owner_banned as boolean | null) ?? false,
});

const COLUMNS = Prisma.sql`p."prompt_id", p."slug", p."title", p."owner_id", p."owner_handle", p."status"::text AS "status", p."archived_by_staff", p."archive_reason",
  p."visibility"::text AS "visibility", p."access"::text AS "access", p."price_minor", p."currency", p."star_count", p."is_seed", p."hub_name",
  p."published_at", p."created_at", p."published_revision_id", p."latest_version", p."latest_state"::text AS "latest_state", p."type"::text AS "type",
  coalesce(o."is_banned_now", false) AS "owner_banned"`;
const FROM = Prisma.sql`FROM "admin_prompt_overview" p LEFT JOIN "admin_user_overview" o ON o."user_id" = p."owner_id"`;

export async function listPrompts(filters: PromptFilters): Promise<{ rows: PromptRow[]; next: PromptCursor | null }> {
  const where: Prisma.Sql[] = [];
  if (filters.q) {
    const like = likePattern(filters.q);
    where.push(Prisma.sql`(p."title" ILIKE ${like} ESCAPE '\\' OR p."slug" ILIKE ${like} ESCAPE '\\' OR p."owner_handle" ILIKE ${like} ESCAPE '\\' OR p."prompt_id"::text = ${filters.q})`);
  }
  if (filters.status === "taken_down") where.push(Prisma.sql`(p."status" = 'archived' AND p."archived_by_staff")`);
  else if (filters.status === "archived") where.push(Prisma.sql`(p."status" = 'archived' AND NOT p."archived_by_staff")`);
  else if (filters.status) where.push(Prisma.sql`p."status"::text = ${filters.status}`);
  if (filters.visibility) where.push(Prisma.sql`p."visibility"::text = ${filters.visibility}`);
  if (filters.access) where.push(Prisma.sql`p."access"::text = ${filters.access}`);
  if (filters.hub) where.push(Prisma.sql`p."hub_name" = ${filters.hub}`);
  if (filters.seed) where.push(filters.seed === "yes" ? Prisma.sql`p."is_seed"` : Prisma.sql`NOT p."is_seed"`);
  if (filters.ownerBanned) where.push(Prisma.sql`coalesce(o."is_banned_now", false)`);
  if (filters.after) where.push(Prisma.sql`(p."created_at", p."prompt_id") < (${new Date(filters.after.at)}::timestamptz, ${filters.after.id}::uuid)`);
  const clause = where.length ? Prisma.sql`WHERE ${Prisma.join(where, " AND ")}` : Prisma.empty;

  const rows = await db.$queryRaw<Sql[]>`
    SELECT ${COLUMNS} ${FROM} ${clause} ORDER BY p."created_at" DESC, p."prompt_id" DESC LIMIT ${PROMPT_PAGE_SIZE + 1}`;
  const page = rows.slice(0, PROMPT_PAGE_SIZE).map(toPrompt);
  const last = page[page.length - 1];
  return { rows: page, next: rows.length > PROMPT_PAGE_SIZE && last ? { at: last.createdAt.toISOString(), id: last.promptId } : null };
}

export async function getPrompt(promptId: string): Promise<PromptRow | null> {
  const rows = await db.$queryRaw<Sql[]>`SELECT ${COLUMNS} ${FROM} WHERE p."prompt_id" = ${promptId}::uuid`;
  return rows[0] ? toPrompt(rows[0]) : null;
}

export async function listPromptHubs(): Promise<string[]> {
  const rows = await db.$queryRaw<{ name: string }[]>`SELECT "name"::text AS "name" FROM "hub" ORDER BY "name"`;
  return rows.map((row) => row.name);
}

export type PromptParts = {
  revisions: { revisionId: string; version: number; state: string; title: string; createdAt: Date; submittedAt: Date | null; approvedAt: Date | null; isLive: boolean }[];
  decisions: { version: number; decision: string; reviewerHandle: string | null; noteToAuthor: string | null; internalNote: string | null; createdAt: Date }[];
  reports: { reason: string; status: string; reporterHandle: string | null; details: string; createdAt: Date; handledAt: Date | null; resolutionNote: string | null }[];
  search: { model: string; isCurrent: boolean; embeddedAt: Date | null; jobStatus: string | null }[];
  orders: number; activeEntitlements: number;
};

export async function getPromptParts(
  promptId: string,
  options: { hideReports?: boolean } = {},
): Promise<PromptParts> {
  const [revisions, decisions, reports, search, orders] = await Promise.all([
    db.$queryRaw<{ revision_id: string; version: number; state: string; title: string; created_at: Date; submitted_at: Date | null; approved_at: Date | null; is_live: boolean }[]>`
      SELECT "revision_id", "version", "state", "title", "created_at", "submitted_at", "approved_at", "is_live"
        FROM "admin_prompt_revisions" WHERE "prompt_id" = ${promptId}::uuid ORDER BY "version" DESC`,
    db.$queryRaw<{ version: number; decision: string; reviewer_handle: string | null; note_to_author: string | null; internal_note: string | null; created_at: Date }[]>`
      SELECT "version", "decision", "reviewer_handle", "note_to_author", "internal_note", "created_at"
        FROM "admin_prompt_decisions" WHERE "prompt_id" = ${promptId}::uuid ORDER BY "created_at" DESC LIMIT 100`,
    options.hideReports
      ? Promise.resolve([])
      : db.$queryRaw<{ reason: string; status: string; reporter_handle: string | null; details: string; created_at: Date; handled_at: Date | null; resolution_note: string | null }[]>`
          SELECT "reason", "status", "reporter_handle", "details", "created_at", "handled_at", "resolution_note"
            FROM "admin_prompt_reports" WHERE "prompt_id" = ${promptId}::uuid ORDER BY "created_at" DESC LIMIT 100`,
    db.$queryRaw<{ model: string; is_current: boolean; embedded_at: Date | null; job_status: string | null }[]>`
      SELECT "model", "is_current", "embedded_at", "job_status"::text AS "job_status" FROM "search_index_status" WHERE "prompt_id" = ${promptId}::uuid ORDER BY "model"`,
    db.$queryRaw<{ orders: number; active: number }[]>`
      SELECT count(*)::integer AS "orders", (count(*) FILTER (WHERE "entitlement_status"::text = 'active'))::integer AS "active"
        FROM "admin_order_overview" WHERE "prompt_id" = ${promptId}::uuid`,
  ]);
  return {
    revisions: revisions.map((r) => ({ revisionId: r.revision_id, version: r.version, state: r.state, title: r.title, createdAt: r.created_at, submittedAt: r.submitted_at, approvedAt: r.approved_at, isLive: r.is_live })),
    decisions: decisions.map((r) => ({ version: r.version, decision: r.decision, reviewerHandle: r.reviewer_handle, noteToAuthor: r.note_to_author, internalNote: r.internal_note, createdAt: r.created_at })),
    reports: reports.map((r) => ({ reason: r.reason, status: r.status, reporterHandle: r.reporter_handle, details: r.details, createdAt: r.created_at, handledAt: r.handled_at, resolutionNote: r.resolution_note })),
    search: search.map((r) => ({ model: r.model, isCurrent: r.is_current, embeddedAt: r.embedded_at, jobStatus: r.job_status })),
    orders: orders[0]?.orders ?? 0, activeEntitlements: orders[0]?.active ?? 0,
  };
}

/** Takedown and restore: audited database functions that check the actor and the rules in SQL. A takedown takes only a published prompt; a restore is bound to the takedown shown. */
export async function takedownPrompt(input: { promptId: string; actorId: string; reason: string }): Promise<void> {
  await db.$executeRaw`SELECT "prompy_moderation_archive"(${input.promptId}::uuid, ${input.actorId}, ${input.reason})`;
}
/** The version of the staff takedown now in force (what the restore page shows), or null. Admins only. */
export async function getTakedownVersion(actorId: string, promptId: string): Promise<string | null> {
  const rows = await db.$queryRaw<{ v: string | null }[]>`SELECT "prompy_admin_takedown_version"(${actorId}, ${promptId}::uuid) AS "v"`;
  return rows[0]?.v ?? null;
}
/** Restores only the takedown the admin was shown; a takedown applied or replaced since is refused as stale. */
export async function restorePrompt(input: { promptId: string; actorId: string; takedownVersion: string }): Promise<void> {
  await db.$executeRaw`SELECT "prompy_admin_restore_bound"(${input.actorId}, ${input.promptId}::uuid, ${input.takedownVersion})`;
}
