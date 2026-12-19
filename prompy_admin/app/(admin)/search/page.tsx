import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { UsageBar } from "@/components/usage-bar";
import { can } from "@/lib/auth/permissions";
import { formatDateTime } from "@/lib/format";
import { messageFor } from "@/lib/review/decision";
import { FRESHNESS, JOB_STATUSES, LOG_RETENTION_DAYS, MODELS, OUTCOMES, parseSearchFilters, SEARCH_MAX, SEARCH_PAGE_SIZE, SEARCH_TABS, searchQuery } from "@/lib/search/filters";
import { parseRunQuery } from "@/lib/search/actions";
import { SEARCH_NOTICES } from "@/lib/search/run";
import { requireStaff } from "@/lib/server/auth/staff";
import { STAFF_ERRORS } from "@/lib/server/auth/staff-admin";
import { getBudgetUsed, jobCounts, listJobs, listLog, listStatus } from "@/lib/server/search";
import { runNowConfigured } from "@/lib/server/search-run";
import { retryAction, runNowAction } from "./actions";
import { SubmitButton } from "@/components/submit-button";
import { FilterForm } from "@/components/filter-form";

export const metadata: Metadata = { title: "Search index" };
// "Run now" waits for the main app's route, which works for up to about 45 seconds.
export const maxDuration = 60;

const TAB_LABEL = { status: "Status", jobs: "Jobs", log: "Log" } as const;

export default async function SearchPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const staff = await requireStaff();
  if (!can(staff.role, "search.operate")) notFound();
  const query = await searchParams;
  const filters = parseSearchFilters(query);
  const error = messageFor(query.error, STAFF_ERRORS);
  const notice = messageFor(query.notice, SEARCH_NOTICES);
  const run = query.notice === "ran" ? parseRunQuery(query) : null;
  const [used, counts] = await Promise.all([getBudgetUsed(), jobCounts()]);
  const configured = runNowConfigured();
  const forceAllowed = can(staff.role, "search.force");
  const page = filters.tab === "status" ? await listStatus(filters) : filters.tab === "jobs" ? await listJobs(filters) : await listLog(filters);
  const link = (offset: number) => `/search${searchQuery(filters, offset)}`;

  return (
    <section className="page">
      <span className="eyebrow">SEARCH INDEX</span>
      <h1>Search index</h1>
      <p className="muted">How each prompt is indexed for meaning-based search, the job queue, and the log. No vectors or prompt text are shown here.</p>
      {notice ? <p role="status" className="form-notice">{notice}</p> : null}
      {run ? (
        <p role="status" className="form-notice">
          Run finished: {run.claimed} picked up, {run.done} done, {run.retried} to retry, {run.failed} failed, {run.pending} still waiting.
          {run.budgetReached ? " The daily budget is used up, so the rest waits until tomorrow." : query.again === "1" ? " Run again to keep going." : ""}
        </p>
      ) : null}
      {error ? <p role="alert" className="form-error">{error}</p> : null}

      <UsageBar used={used} label="Embedding budget today" now={new Date()} />

      <div className="actions-row">
        <form action={runNowAction}>
          <SubmitButton disabled={!configured}>Run the queue now</SubmitButton>
        </form>
        <form action={retryAction}>
          <input type="hidden" name="confirm" value="yes" />
          <SubmitButton>Retry failed jobs{counts.failed ? ` (${counts.failed})` : ""}</SubmitButton>
        </form>
        {forceAllowed ? <Link href="/search/reindex?target=all" className="link-button">Re-index everything…</Link> : null}
      </div>
      {!configured ? <p className="muted">Run now is not set up yet (it needs two settings on the admin site). Jobs still run after searches and once a day.</p> : null}
      <p className="muted">Jobs: {JOB_STATUSES.map((s) => `${counts[s] ?? 0} ${s}`).join(" · ")}</p>

      <nav aria-label="Search tabs" className="tabs">
        {SEARCH_TABS.map((tab) => (
          <Link key={tab} href={`/search?tab=${tab}`} aria-current={filters.tab === tab ? "page" : undefined} className="link-button">{TAB_LABEL[tab]}</Link>
        ))}
      </nav>

      <FilterForm>
        <input type="hidden" name="tab" value={filters.tab} />
        <label className="field"><span>Prompt (title or address)</span><input type="search" name="q" defaultValue={filters.q ?? ""} maxLength={SEARCH_MAX} autoComplete="off" /></label>
        {filters.tab !== "jobs" ? (
          <label className="field"><span>Model</span>
            <select name="model" defaultValue={filters.model ?? ""}><option value="">Any</option>{MODELS.map((m) => <option key={m} value={m}>{m}</option>)}</select>
          </label>
        ) : null}
        {filters.tab === "status" ? (
          <label className="field"><span>Freshness</span>
            <select name="fresh" defaultValue={filters.fresh ?? ""}><option value="">Any</option>{FRESHNESS.map((m) => <option key={m} value={m}>{m}</option>)}</select>
          </label>
        ) : null}
        {filters.tab !== "log" ? (
          <label className="field"><span>Job state</span>
            <select name="job" defaultValue={filters.job ?? ""}><option value="">Any</option>{JOB_STATUSES.map((m) => <option key={m} value={m}>{m}</option>)}</select>
          </label>
        ) : (
          <>
            <label className="field"><span>Outcome</span>
              <select name="outcome" defaultValue={filters.outcome ?? ""}><option value="">Any</option>{OUTCOMES.map((m) => <option key={m} value={m}>{m}</option>)}</select>
            </label>
            <label className="field"><span>From (UTC)</span><input type="date" name="from" defaultValue={filters.fromText} /></label>
            <label className="field"><span>To (UTC)</span><input type="date" name="to" defaultValue={filters.toText} /></label>
          </>
        )}
        <SubmitButton pendingText="Loading…">Filter</SubmitButton>
      </FilterForm>
      {filters.tab === "log" ? <p className="muted">The log is kept {LOG_RETENTION_DAYS} days.</p> : null}

      <div className="table-wrap">
        {filters.tab === "status" && "rows" in page ? (
          <table className="table">
            <thead><tr><th scope="col">Prompt</th><th scope="col">Model</th><th scope="col">Indexed</th><th scope="col">Embedded</th><th scope="col">Latest job</th></tr></thead>
            <tbody>
              {(page.rows as Awaited<ReturnType<typeof listStatus>>["rows"]).map((r) => (
                <tr key={`${r.promptId}-${r.model}`}>
                  <td className="break"><Link href={`/prompts/${r.promptId}`} prefetch={false}>{r.title || r.slug}</Link></td>
                  <td>{r.model}</td>
                  <td>{r.isCurrent ? "Current" : r.embeddedAt ? "Stale" : "Not yet"}</td>
                  <td className="nowrap">{r.embeddedAt ? formatDateTime(r.embeddedAt) : "never"}</td>
                  <td className="break">{r.jobStatus ?? "none"}{r.jobStatus === "failed" && r.jobLastError ? `: ${r.jobLastError}` : ""}</td>
                </tr>
              ))}
              {page.rows.length === 0 ? <tr><td colSpan={5} className="muted">Nothing matches.</td></tr> : null}
            </tbody>
          </table>
        ) : null}
        {filters.tab === "jobs" ? (
          <table className="table">
            <thead><tr><th scope="col">Prompt</th><th scope="col">State</th><th scope="col">Attempts</th><th scope="col">Next run</th><th scope="col">Error</th></tr></thead>
            <tbody>
              {(page.rows as Awaited<ReturnType<typeof listJobs>>["rows"]).map((r) => (
                <tr key={r.jobId}>
                  <td className="break">{r.promptId ? <Link href={`/prompts/${r.promptId}`} prefetch={false}>{r.title || r.slug}</Link> : "unknown"}</td>
                  <td>{r.status}</td><td>{r.attempts}</td><td className="nowrap">{formatDateTime(r.runAfter)}</td><td className="break">{r.lastError ?? ""}</td>
                </tr>
              ))}
              {page.rows.length === 0 ? <tr><td colSpan={5} className="muted">No jobs match.</td></tr> : null}
            </tbody>
          </table>
        ) : null}
        {filters.tab === "log" ? (
          <table className="table">
            <thead><tr><th scope="col">When</th><th scope="col">Prompt</th><th scope="col">Model</th><th scope="col">Outcome</th><th scope="col">Tokens</th><th scope="col">Time</th><th scope="col">Source</th><th scope="col">Error</th></tr></thead>
            <tbody>
              {(page.rows as Awaited<ReturnType<typeof listLog>>["rows"]).map((r) => (
                <tr key={r.id}>
                  <td className="nowrap">{formatDateTime(r.createdAt)}</td>
                  <td className="break">{r.promptId ? <Link href={`/prompts/${r.promptId}`} prefetch={false}>{r.slug ?? "prompt"}</Link> : "deleted"}</td>
                  <td>{r.model}</td><td>{r.outcome}</td><td>{r.tokens ?? ""}</td><td>{r.durationMs === null ? "" : `${r.durationMs} ms`}</td><td>{r.runSource}</td><td className="break">{r.error ?? ""}</td>
                </tr>
              ))}
              {page.rows.length === 0 ? <tr><td colSpan={8} className="muted">Nothing in the log matches.</td></tr> : null}
            </tbody>
          </table>
        ) : null}
      </div>
      <p>
        {filters.offset > 0 ? <Link href={link(Math.max(0, filters.offset - SEARCH_PAGE_SIZE))} className="link-button">Previous {SEARCH_PAGE_SIZE}</Link> : null}{" "}
        {page.more ? <Link href={link(filters.offset + SEARCH_PAGE_SIZE)} className="link-button">Next {SEARCH_PAGE_SIZE}</Link> : null}
      </p>
    </section>
  );
}
