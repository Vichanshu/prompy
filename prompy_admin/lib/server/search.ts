import "server-only";

import { db } from "@/lib/db";
import { Prisma } from "@/lib/generated/prisma/client";

import { LOG_RETENTION_DAYS, SEARCH_PAGE_SIZE, type SearchFilters } from "../search/filters";
import { likePattern } from "../users/filters";

/**
 * Reads the search operations pages need (views the role already has, plus the budget
 * view) and calls the audited functions that queue work. Nothing here sees a vector,
 * embedded text or a provider response; the views carry only status, counts and short
 * reasons.
 */
export type StatusRow = { promptId: string; slug: string; title: string; model: string; embeddedAt: Date | null; isCurrent: boolean; textChangedAt: Date | null; jobStatus: string | null; jobAttempts: number | null; jobRunAfter: Date | null; jobLastError: string | null };
export type JobRow = { jobId: string; promptId: string | null; slug: string | null; title: string | null; status: string; attempts: number; runAfter: Date; lastError: string | null; createdAt: Date };
export type LogRow = { id: string; createdAt: Date; promptId: string | null; slug: string | null; model: string; outcome: string; error: string | null; tokens: number | null; durationMs: number | null; runSource: string };

type Row = Record<string, unknown>;
const text = (value: unknown) => (value === null || value === undefined ? null : String(value));
const toStatus = (r: Row): StatusRow => ({ promptId: String(r.prompt_id), slug: String(r.slug), title: String(r.title ?? ""), model: String(r.model), embeddedAt: (r.embedded_at as Date | null) ?? null, isCurrent: Boolean(r.is_current), textChangedAt: (r.text_changed_at as Date | null) ?? null, jobStatus: text(r.job_status), jobAttempts: r.job_attempts === null ? null : Number(r.job_attempts), jobRunAfter: (r.job_run_after as Date | null) ?? null, jobLastError: text(r.job_last_error) });
const toJob = (r: Row): JobRow => ({ jobId: String(r.job_id), promptId: text(r.prompt_id), slug: text(r.slug), title: text(r.title), status: String(r.status), attempts: Number(r.attempts), runAfter: r.run_after as Date, lastError: text(r.last_error), createdAt: r.created_at as Date });
const toLog = (r: Row): LogRow => ({ id: String(r.id), createdAt: r.created_at as Date, promptId: text(r.prompt_id), slug: text(r.slug), model: String(r.model), outcome: String(r.outcome), error: text(r.error), tokens: r.tokens === null ? null : Number(r.tokens), durationMs: r.duration_ms === null ? null : Number(r.duration_ms), runSource: String(r.run_source) });

const whereOf = (parts: Prisma.Sql[]) => (parts.length ? Prisma.sql`WHERE ${Prisma.join(parts, " AND ")}` : Prisma.empty);
const searchLike = (q: string) => { const like = likePattern(q); return Prisma.sql`("slug" ILIKE ${like} ESCAPE '\\' OR "title" ILIKE ${like} ESCAPE '\\')`; };

export async function listStatus(f: SearchFilters, promptId?: string): Promise<{ rows: StatusRow[]; more: boolean }> {
  const where: Prisma.Sql[] = [];
  if (promptId) where.push(Prisma.sql`"prompt_id" = ${promptId}::uuid`);
  if (f.q) where.push(searchLike(f.q));
  if (f.model) where.push(Prisma.sql`"model" = ${f.model}`);
  if (f.fresh) where.push(f.fresh === "current" ? Prisma.sql`"is_current"` : Prisma.sql`NOT "is_current"`);
  if (f.job) where.push(Prisma.sql`"job_status"::text = ${f.job}`);
  const rows = await db.$queryRaw<Row[]>`SELECT * FROM "search_index_status" ${whereOf(where)} ORDER BY "slug", "model" OFFSET ${f.offset} LIMIT ${SEARCH_PAGE_SIZE + 1}`;
  return { rows: rows.slice(0, SEARCH_PAGE_SIZE).map(toStatus), more: rows.length > SEARCH_PAGE_SIZE };
}

export async function listJobs(f: SearchFilters, promptId?: string): Promise<{ rows: JobRow[]; more: boolean }> {
  const where: Prisma.Sql[] = [];
  if (promptId) where.push(Prisma.sql`"prompt_id" = ${promptId}::uuid`);
  if (f.q) where.push(searchLike(f.q));
  if (f.job) where.push(Prisma.sql`"status"::text = ${f.job}`);
  const rows = await db.$queryRaw<Row[]>`SELECT * FROM "search_embedding_jobs" ${whereOf(where)} ORDER BY "created_at" DESC, "job_id" OFFSET ${f.offset} LIMIT ${SEARCH_PAGE_SIZE + 1}`;
  return { rows: rows.slice(0, SEARCH_PAGE_SIZE).map(toJob), more: rows.length > SEARCH_PAGE_SIZE };
}

export async function listLog(f: SearchFilters, promptId?: string, limit = SEARCH_PAGE_SIZE): Promise<{ rows: LogRow[]; more: boolean }> {
  const where: Prisma.Sql[] = [Prisma.sql`"created_at" > now() - make_interval(days => ${LOG_RETENTION_DAYS})`];
  if (promptId) where.push(Prisma.sql`"prompt_id" = ${promptId}::uuid`);
  // "Title or address": the log view carries the address only, so titles are matched through the status view (which the role can read).
  if (f.q) {
    const like = likePattern(f.q);
    where.push(Prisma.sql`("slug" ILIKE ${like} ESCAPE '\\' OR "prompt_id" IN (SELECT "prompt_id" FROM "search_index_status" WHERE "title" ILIKE ${like} ESCAPE '\\'))`);
  }
  if (f.model) where.push(Prisma.sql`"model" = ${f.model}`);
  if (f.outcome) where.push(Prisma.sql`"outcome"::text = ${f.outcome}`);
  if (f.from) where.push(Prisma.sql`"created_at" >= ${f.from}`);
  if (f.to) where.push(Prisma.sql`"created_at" < ${new Date(f.to.getTime() + 86_400_000)}`);
  const rows = await db.$queryRaw<Row[]>`SELECT * FROM "search_embedding_log" ${whereOf(where)} ORDER BY "created_at" DESC, "id" DESC OFFSET ${f.offset} LIMIT ${limit + 1}`;
  return { rows: rows.slice(0, limit).map(toLog), more: rows.length > limit };
}

/** Counts of jobs by state, for the header of the Search page. */
export async function jobCounts(): Promise<Record<string, number>> {
  const rows = await db.$queryRaw<{ status: string; n: number }[]>`SELECT "status"::text AS "status", count(*)::int AS "n" FROM "search_embedding_jobs" GROUP BY 1`;
  return Object.fromEntries(rows.map((r) => [r.status, r.n]));
}

export async function getBudgetUsed(): Promise<number> {
  const rows = await db.$queryRaw<{ estimated_used: bigint }[]>`SELECT "estimated_used" FROM "admin_search_budget"`;
  return Number(rows[0]?.estimated_used ?? 0);
}

/** Queue embedding for these prompts, or every indexed prompt when `promptIds` is null. Audited in SQL. */
export async function reindex(actorId: string, promptIds: string[] | null, force: boolean): Promise<number> {
  const rows = promptIds
    ? await db.$queryRaw<{ n: number }[]>`SELECT "prompy_admin_search_reindex"(${actorId}, ${promptIds}::uuid[], ${force}) AS "n"`
    : await db.$queryRaw<{ n: number }[]>`SELECT "prompy_admin_search_reindex"(${actorId}, NULL::uuid[], ${force}) AS "n"`;
  return Number(rows[0]?.n ?? 0);
}

export async function retryFailed(actorId: string): Promise<number> {
  const rows = await db.$queryRaw<{ n: number }[]>`SELECT "prompy_admin_search_retry_failed"(${actorId}) AS "n"`;
  return Number(rows[0]?.n ?? 0);
}

/** Writes the "ran the queue now" audit entry (counts only). */
export async function logRun(actorId: string, run: { claimed: number; done: number; retried: number; failed: number; budgetReached: boolean }): Promise<void> {
  await db.$executeRaw`SELECT "prompy_admin_search_log_run"(${actorId}, ${run.claimed}::integer, ${run.done}::integer, ${run.retried}::integer, ${run.failed}::integer, ${run.budgetReached})`;
}
