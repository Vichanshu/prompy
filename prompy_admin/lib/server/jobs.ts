import "server-only";

import { db } from "@/lib/db";
import { Prisma } from "@/lib/generated/prisma/client";

import { JOB_PAGE_SIZE, type JobFilters } from "../jobs/rules";

/** Reads the run log and the queue overview from the two admin views. Read-only; no payloads or per-job errors. */
export type RunRow = { runId: string; jobName: string; trigger: string; startedAt: Date; finishedAt: Date | null; state: string; durationMs: number; counts: unknown; error: string | null };
export type QueueRow = { kind: string; status: string; jobs: number; oldestCreatedAt: Date | null; nextRunAfter: Date | null; maxAttempts: number };

type Row = Record<string, unknown>;
const toRun = (r: Row): RunRow => ({ runId: String(r.run_id), jobName: String(r.job_name), trigger: String(r.trigger), startedAt: r.started_at as Date, finishedAt: (r.finished_at as Date | null) ?? null, state: String(r.display_status), durationMs: Number(r.duration_ms ?? 0), counts: r.counts, error: r.error === null ? null : String(r.error) });

export async function listRuns(f: JobFilters): Promise<{ rows: RunRow[]; more: boolean }> {
  const where: Prisma.Sql[] = [];
  if (f.job) where.push(Prisma.sql`"job_name" = ${f.job}`);
  if (f.trigger) where.push(Prisma.sql`"trigger" = ${f.trigger}`);
  if (f.state) where.push(Prisma.sql`"display_status" = ${f.state}`);
  if (f.from) where.push(Prisma.sql`"started_at" >= ${f.from}`);
  if (f.to) where.push(Prisma.sql`"started_at" < ${new Date(f.to.getTime() + 86_400_000)}`);
  const clause = where.length ? Prisma.sql`WHERE ${Prisma.join(where, " AND ")}` : Prisma.empty;
  const rows = await db.$queryRaw<Row[]>`SELECT * FROM "admin_cron_runs" ${clause} ORDER BY "started_at" DESC, "run_id" DESC OFFSET ${f.offset} LIMIT ${JOB_PAGE_SIZE + 1}`;
  return { rows: rows.slice(0, JOB_PAGE_SIZE).map(toRun), more: rows.length > JOB_PAGE_SIZE };
}

export async function getRun(runId: string): Promise<RunRow | null> {
  const rows = await db.$queryRaw<Row[]>`SELECT * FROM "admin_cron_runs" WHERE "run_id" = ${runId}::uuid`;
  return rows[0] ? toRun(rows[0]) : null;
}

/** For one job: the last finished scheduled run, the first scheduled run, and the latest run of any kind. */
export async function jobSummary(jobName: string): Promise<{ lastScheduledFinished: Date | null; firstScheduled: Date | null; latest: RunRow | null }> {
  const [dates, latest] = await Promise.all([
    db.$queryRaw<{ last_ok: Date | null; first_run: Date | null }[]>`
      SELECT max("finished_at") FILTER (WHERE "display_status" IN ('ok', 'partial')) AS "last_ok", min("started_at") AS "first_run"
        FROM "admin_cron_runs" WHERE "job_name" = ${jobName} AND "trigger" = 'vercel-cron'`,
    db.$queryRaw<Row[]>`SELECT * FROM "admin_cron_runs" WHERE "job_name" = ${jobName} ORDER BY "started_at" DESC LIMIT 1`,
  ]);
  return { lastScheduledFinished: dates[0]?.last_ok ?? null, firstScheduled: dates[0]?.first_run ?? null, latest: latest[0] ? toRun(latest[0]) : null };
}

export async function queueOverview(): Promise<QueueRow[]> {
  const rows = await db.$queryRaw<Row[]>`SELECT * FROM "admin_job_overview" ORDER BY "kind", "status"`;
  return rows.map((r) => ({ kind: String(r.kind), status: String(r.status), jobs: Number(r.jobs), oldestCreatedAt: (r.oldest_created_at as Date | null) ?? null, nextRunAfter: (r.next_run_after as Date | null) ?? null, maxAttempts: Number(r.max_attempts) }));
}
