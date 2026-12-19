import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { can } from "@/lib/auth/permissions";
import { formatDateTime } from "@/lib/format";
import { countLines, JOB_NAMES, JOB_PAGE_SIZE, jobQuery, missedState, parseJobFilters, RUN_STATES, STATE_LABEL, TRIGGER_LABEL, TRIGGERS, MISSED_AFTER_HOURS } from "@/lib/jobs/rules";
import { requireStaff } from "@/lib/server/auth/staff";
import { jobSummary, listRuns, queueOverview } from "@/lib/server/jobs";
import { SubmitButton } from "@/components/submit-button";
import { FilterForm } from "@/components/filter-form";

export const metadata: Metadata = { title: "Cron and jobs" };

const stateLabel = (state: string) => (Object.hasOwn(STATE_LABEL, state) ? STATE_LABEL[state as keyof typeof STATE_LABEL] : state);
const triggerLabel = (trigger: string) => (Object.hasOwn(TRIGGER_LABEL, trigger) ? TRIGGER_LABEL[trigger as keyof typeof TRIGGER_LABEL] : trigger);

export default async function JobsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const staff = await requireStaff();
  if (!can(staff.role, "jobs.view")) notFound();
  const filters = parseJobFilters(await searchParams);
  const now = new Date();
  const [runs, queue, summaries] = await Promise.all([listRuns(filters), queueOverview(), Promise.all(JOB_NAMES.map(async (name) => ({ name, ...(await jobSummary(name)) })))]);
  const link = (offset: number) => `/jobs${jobQuery(filters, offset)}`;

  return (
    <section className="page">
      <span className="eyebrow">CRON AND JOBS</span>
      <h1>Cron and jobs</h1>
      <p className="muted">When the background jobs ran and what they did, and what is waiting in the queue. Read-only. Runs are kept 180 days.</p>

      <h2>Scheduled jobs</h2>
      {summaries.map((job) => {
        const missed = missedState(job.lastScheduledFinished, job.firstScheduled, now);
        return (
          <div key={job.name} className={`job-card job-${missed.state}`}>
            <p>
              <strong>{job.name}</strong>{" "}
              {missed.state === "missed" ? <span className="badge badge-red" role="status">Missed: no scheduled run finished in the last {MISSED_AFTER_HOURS} hours</span> : null}
              {missed.state === "ok" ? <span className="badge badge-ok">On schedule</span> : null}
              {missed.state === "none" ? <span className="badge">Nothing recorded yet</span> : null}
            </p>
            <p className="muted">
              Last finished scheduled run: {job.lastScheduledFinished ? formatDateTime(job.lastScheduledFinished) : "none yet"}
              {job.latest ? ` · latest run of any kind: ${stateLabel(job.latest.state).toLowerCase()}, ${formatDateTime(job.latest.startedAt)}` : ""}
            </p>
            {missed.state === "none" ? <p className="muted">Runs are recorded from the release that added this page. The first scheduled run (00:30 UTC) will appear here.</p> : null}
          </div>
        );
      })}

      <h2>Queue</h2>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th scope="col">Kind</th><th scope="col">State</th><th scope="col">Jobs</th><th scope="col">Oldest</th><th scope="col">Next due</th><th scope="col">Most attempts</th></tr></thead>
          <tbody>
            {queue.map((row) => (
              <tr key={`${row.kind}-${row.status}`}>
                <td>{row.kind}</td><td>{row.status}</td><td>{row.jobs}</td>
                <td className="nowrap">{row.oldestCreatedAt ? formatDateTime(row.oldestCreatedAt) : ""}</td>
                <td className="nowrap">{row.nextRunAfter ? formatDateTime(row.nextRunAfter) : ""}</td>
                <td>{row.maxAttempts}</td>
              </tr>
            ))}
            {queue.length === 0 ? <tr><td colSpan={6} className="muted">The queue is empty.</td></tr> : null}
          </tbody>
        </table>
      </div>

      <h2>Run history</h2>
      <FilterForm>
        <label className="field"><span>Job</span><select name="job" defaultValue={filters.job ?? ""}><option value="">Any</option>{JOB_NAMES.map((j) => <option key={j} value={j}>{j}</option>)}</select></label>
        <label className="field"><span>Started by</span><select name="trigger" defaultValue={filters.trigger ?? ""}><option value="">Any</option>{TRIGGERS.map((t) => <option key={t} value={t}>{triggerLabel(t)}</option>)}</select></label>
        <label className="field"><span>State</span><select name="state" defaultValue={filters.state ?? ""}><option value="">Any</option>{RUN_STATES.map((s) => <option key={s} value={s}>{stateLabel(s)}</option>)}</select></label>
        <label className="field"><span>From (UTC)</span><input type="date" name="from" defaultValue={filters.fromText} /></label>
        <label className="field"><span>To (UTC)</span><input type="date" name="to" defaultValue={filters.toText} /></label>
        <SubmitButton pendingText="Loading…">Filter</SubmitButton>
      </FilterForm>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th scope="col">Started</th><th scope="col">Job</th><th scope="col">Started by</th><th scope="col">State</th><th scope="col">Took</th><th scope="col">What it did</th></tr></thead>
          <tbody>
            {runs.rows.map((run) => (
              <tr key={run.runId}>
                <td className="nowrap"><Link href={`/jobs/runs/${run.runId}`} prefetch={false}>{formatDateTime(run.startedAt)}</Link></td>
                <td>{run.jobName}</td><td>{triggerLabel(run.trigger)}</td><td>{stateLabel(run.state)}</td>
                <td>{run.finishedAt ? `${(run.durationMs / 1000).toFixed(1)} s` : ""}</td>
                <td className="break">{countLines(run.counts).slice(0, 4).join(", ")}{run.error ? ` · ${run.error}` : ""}</td>
              </tr>
            ))}
            {runs.rows.length === 0 ? <tr><td colSpan={6} className="muted">No runs recorded{filters.job || filters.trigger || filters.state || filters.from || filters.to ? " for these filters" : " yet"}.</td></tr> : null}
          </tbody>
        </table>
      </div>
      <p>
        {filters.offset > 0 ? <Link href={link(Math.max(0, filters.offset - JOB_PAGE_SIZE))} className="link-button">Previous {JOB_PAGE_SIZE}</Link> : null}{" "}
        {runs.more ? <Link href={link(filters.offset + JOB_PAGE_SIZE)} className="link-button">Next {JOB_PAGE_SIZE}</Link> : null}
      </p>
    </section>
  );
}
