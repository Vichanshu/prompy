import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { can } from "@/lib/auth/permissions";
import { formatDateTime } from "@/lib/format";
import { REPORT_NOTICES, REPORT_PAGE_SIZE, REPORT_REASONS, REPORT_STATUSES, parseReportFilters, reasonLabel, reportQuery, STATUS_LABEL, REASON_LABEL } from "@/lib/reports/rules";
import { messageFor } from "@/lib/review/decision";
import { requireStaff } from "@/lib/server/auth/staff";
import { STAFF_ERRORS } from "@/lib/server/auth/staff-admin";
import { listQueue, statusCounts } from "@/lib/server/reports";
import { SubmitButton } from "@/components/submit-button";
import { FilterForm } from "@/components/filter-form";
import { ownReportsScope } from "@/lib/reports/scope";

export const metadata: Metadata = { title: "Reports" };

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const staff = await requireStaff();
  if (!can(staff.role, "report.resolve")) notFound();
  const query = await searchParams;
  const filters = parseReportFilters(query);
  const [queue, counts] = await Promise.all([listQueue(filters, ownReportsScope(staff)), statusCounts(filters.reason, ownReportsScope(staff))]);
  const notice = messageFor(query.notice, REPORT_NOTICES);
  const error = messageFor(query.error, STAFF_ERRORS);

  return (
    <section className="page">
      <span className="eyebrow">REPORTS</span>
      <h1>Reports</h1>
      <p className="muted">Reports from members, grouped by prompt, oldest first. Every report is in exactly one tab. Reporters are shown to staff only.</p>
      {notice ? <p role="status" className="form-notice">{notice}</p> : null}
      {error ? <p role="alert" className="form-error">{error}</p> : null}

      <nav aria-label="Report status" className="tabs">
        {REPORT_STATUSES.map((status) => (
          <Link key={status} href={`/reports${reportQuery({ ...filters, status }, 0)}`} aria-current={status === filters.status ? "page" : undefined} className="link-button">
            {STATUS_LABEL[status]} ({counts[status] ?? 0})
          </Link>
        ))}
      </nav>

      <FilterForm>
        <input type="hidden" name="status" value={filters.status} />
        <label className="field"><span>Reason</span>
          <select name="reason" defaultValue={filters.reason ?? ""}>
            <option value="">Any</option>
            {REPORT_REASONS.map((reason) => <option key={reason} value={reason}>{REASON_LABEL[reason]}</option>)}
          </select>
        </label>
        <SubmitButton pendingText="Loading…">Filter</SubmitButton>
      </FilterForm>

      <div className="table-wrap">
        <table className="table">
          <thead><tr><th scope="col">Prompt</th><th scope="col">Reports</th><th scope="col">Reasons</th><th scope="col">Oldest</th><th scope="col">Prompt is</th></tr></thead>
          <tbody>
            {queue.rows.map((group) => (
              <tr key={group.promptId}>
                <td className="break"><Link href={`/reports/${group.firstReportId}`} prefetch={false}>{group.title || group.slug}</Link></td>
                <td>{group.reports}{group.reportsInPrompt > group.reports ? ` of ${group.reportsInPrompt}` : ""}</td>
                <td>{group.reasons.map(reasonLabel).join(", ")}</td>
                <td className="nowrap">{formatDateTime(group.oldest)}</td>
                <td>{group.promptStatus}</td>
              </tr>
            ))}
            {queue.rows.length === 0 ? <tr><td colSpan={5} className="muted">No {STATUS_LABEL[filters.status].toLowerCase()} reports{filters.reason ? " for this reason" : ""}.</td></tr> : null}
          </tbody>
        </table>
      </div>
      <p>
        {filters.offset > 0 ? <Link href={`/reports${reportQuery(filters, Math.max(0, filters.offset - REPORT_PAGE_SIZE))}`} className="link-button">Previous {REPORT_PAGE_SIZE}</Link> : null}{" "}
        {queue.more ? <Link href={`/reports${reportQuery(filters, filters.offset + REPORT_PAGE_SIZE)}`} className="link-button">Next {REPORT_PAGE_SIZE}</Link> : null}
      </p>
    </section>
  );
}
