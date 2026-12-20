import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { can } from "@/lib/auth/permissions";
import { formatDateTime } from "@/lib/format";
import { BULK_MAX, isReporterId, NOTE_MAX, reasonLabel } from "@/lib/reports/rules";
import { messageFor } from "@/lib/review/decision";
import { requireStaff } from "@/lib/server/auth/staff";
import { STAFF_ERRORS } from "@/lib/server/auth/staff-admin";
import { reporterOpenReports } from "@/lib/server/reports";
import { bulkDismissAction } from "../../actions";
import { SubmitButton } from "@/components/submit-button";
import { ownReportsScope } from "@/lib/reports/scope";

export const metadata: Metadata = { title: "Dismiss reports from one reporter", referrer: "no-referrer" };

export default async function ReporterReportsPage({ params, searchParams }: { params: Promise<{ reporterId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const staff = await requireStaff();
  if (!can(staff.role, "report.bulk_dismiss")) notFound();
  const { reporterId } = await params;
  if (!isReporterId(reporterId)) notFound();
  const { handle, reports, more } = await reporterOpenReports(reporterId, ownReportsScope(staff));
  const error = messageFor((await searchParams).error, STAFF_ERRORS);

  return (
    <section className="page review">
      <p><Link href="/reports" className="link-button">Back to reports</Link></p>
      <span className="eyebrow">REPORTER</span>
      <h1>Open reports from {handle ? `@${handle}` : "this reporter"}</h1>
      <p className="muted">For obvious spam from one person. Only the reports listed here are dismissed, and only if they are still open. At most {BULK_MAX} at a time.</p>
      {error ? <p role="alert" className="form-error">{error}</p> : null}
      {reports.length ? (
        <>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th scope="col">Prompt</th><th scope="col">Reason</th><th scope="col">Filed</th></tr></thead>
              <tbody>
                {reports.map((r) => (
                  <tr key={r.reportId}>
                    <td className="break"><Link href={`/reports/${r.reportId}`} prefetch={false}>{r.title || r.slug}</Link></td>
                    <td>{reasonLabel(r.reason)}</td>
                    <td className="nowrap">{formatDateTime(r.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {more ? <p className="muted">There are more than {BULK_MAX}. Dismiss these first, then come back for the rest.</p> : null}
          <form action={bulkDismissAction} className="form decision">
            <input type="hidden" name="reporter" value={reporterId} />
            <input type="hidden" name="ids" value={reports.map((r) => r.reportId).join(",")} />
            <input type="hidden" name="confirm" value="yes" />
            <label className="field">
              <span>Note for the record (required, up to {NOTE_MAX} characters)</span>
              <textarea name="note" rows={3} maxLength={NOTE_MAX} required />
            </label>
            <div className="actions"><SubmitButton>Dismiss these {reports.length} report{reports.length === 1 ? "" : "s"}</SubmitButton></div>
          </form>
        </>
      ) : <p className="muted">This reporter has no open reports.</p>}
    </section>
  );
}
