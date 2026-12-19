import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { can } from "@/lib/auth/permissions";
import { formatDateTime } from "@/lib/format";
import { canResolve, isReportId, NOTE_MAX, reasonLabel, STATUS_LABEL, type ReportStatus } from "@/lib/reports/rules";
import { messageFor } from "@/lib/review/decision";
import { requireStaff } from "@/lib/server/auth/staff";
import { STAFF_ERRORS } from "@/lib/server/auth/staff-admin";
import { contentMatches, getReport, siblingReports } from "@/lib/server/reports";
import { readBodies } from "@/lib/server/review";
import { resolveReportAction } from "../actions";
import { SubmitButton } from "@/components/submit-button";
import { ownReportsScope } from "@/lib/reports/scope";
import { mayActOnOwn } from "@/lib/auth/roles";

export const metadata: Metadata = { title: "Report", referrer: "no-referrer" };

const statusLabel = (status: string) => (Object.hasOwn(STATUS_LABEL, status) ? STATUS_LABEL[status as ReportStatus] : status);

export default async function ReportPage({ params, searchParams }: { params: Promise<{ reportId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const staff = await requireStaff();
  if (!can(staff.role, "report.resolve")) notFound();
  const { reportId } = await params;
  if (!isReportId(reportId)) notFound();
  const report = await getReport(reportId, ownReportsScope(staff));
  if (!report) notFound();
  const error = messageFor((await searchParams).error, STAFF_ERRORS);
  const mayRead = can(staff.role, "prompt.read_text");
  const [siblings, matches, bodies] = await Promise.all([
    siblingReports(report.promptId, report.reportId, ownReportsScope(staff)),
    report.reason === "copied" ? contentMatches(report.promptId) : Promise.resolve([]),
    mayRead && report.revisionId ? readBodies(report.revisionId, staff.prompyUserId) : Promise.resolve([]),
  ]);
  const main = bodies.find((part) => part.kind === "main")?.body ?? "";
  const variants = bodies.filter((part) => part.kind !== "main");
  const open = canResolve(report, staff.prompyUserId, staff.role);
  const canTakeDown = can(staff.role, "prompt.takedown") && report.promptStatus === "published" && (report.ownerId !== staff.prompyUserId || mayActOnOwn(staff.role));

  return (
    <section className="page review">
      <p><Link href="/reports" className="link-button">Back to reports</Link></p>
      <span className="eyebrow">REPORT · {statusLabel(report.status).toUpperCase()}</span>
      <h1>{report.title || report.slug}</h1>
      <p className="muted">
        {reasonLabel(report.reason)} · filed {formatDateTime(report.createdAt)} by {report.reporterHandle ? `@${report.reporterHandle}` : "a member whose account is gone"} · prompt is {report.promptStatus}
      </p>
      {error ? <p role="alert" className="form-error">{error}</p> : null}

      <h2>What the reporter said</h2>
      <p className="plain-text">{report.details || "No details were given."}</p>

      <h2>The prompt</h2>
      <p>
        <Link href={`/prompts/${report.promptId}`}>Open the prompt page</Link>
        {report.ownerId ? <> · by {report.ownerHandle ? `@${report.ownerHandle}` : "its owner"}{can(staff.role, "user.view") ? <> (<Link href={`/users/${report.ownerId}`}>member page</Link>)</> : null}</> : null}
      </p>
      {mayRead ? <pre className="prompt-text">{main || "(no main text)"}</pre> : <p className="muted">You cannot read prompt text.</p>}
      {mayRead ? variants.map((part, index) => (
        <div key={part.variantId ?? index} className="review-field">
          <h3>{part.modelName ?? "Model variant"} text</h3>
          <pre className="prompt-text">{part.body || "(empty)"}</pre>
        </div>
      )) : null}

      <h2>The creator&apos;s history</h2>
      <p>{report.ownerPrompts} prompt{report.ownerPrompts === 1 ? "" : "s"}, {report.ownerReports} report{report.ownerReports === 1 ? "" : "s"} in all, {report.ownerReportsActioned} actioned.</p>

      <h2>The reporter</h2>
      <p>{report.reporterReports} report{report.reporterReports === 1 ? "" : "s"} filed in all, {report.reporterDismissed} dismissed.{" "}
        {can(staff.role, "report.bulk_dismiss") && report.reporterId ? <Link href={`/reports/reporter/${report.reporterId}`}>Review this reporter&apos;s open reports</Link> : null}
      </p>

      <h2>Other reports on this prompt</h2>
      {siblings.length ? (
        <ul className="plain-list">
          {siblings.map((s) => (
            <li key={s.reportId}><Link href={`/reports/${s.reportId}`} prefetch={false}>{reasonLabel(s.reason)}</Link> · {statusLabel(s.status)} · {formatDateTime(s.createdAt)} · {s.reporterHandle ? `@${s.reporterHandle}` : "a member whose account is gone"}</li>
          ))}
        </ul>
      ) : <p className="muted">None.</p>}

      {report.reason === "copied" ? (
        <>
          <h2>Possible copies</h2>
          {matches.length ? (
            <ul className="plain-list">
              {matches.map((m) => (
                <li key={m.promptId}><Link href={`/prompts/${m.promptId}`} prefetch={false}>{m.title || m.slug}</Link> · {m.status} · {m.ownerHandle ? `@${m.ownerHandle}` : "no owner"} · created {formatDateTime(m.createdAt)}</li>
              ))}
            </ul>
          ) : <p className="muted">No other prompt has a version with identical text.</p>}
        </>
      ) : null}

      {report.status !== "open" ? (
        <>
          <h2>How it was resolved</h2>
          <p>{statusLabel(report.status)}{report.handledByHandle ? ` by @${report.handledByHandle}` : ""}{report.handledAt ? ` on ${formatDateTime(report.handledAt)}` : ""}.</p>
          <p className="plain-text">{report.resolutionNote}</p>
        </>
      ) : null}

      {open ? (
        <>
          <h2>Resolve</h2>
          <p className="muted">
            Action means you acted on it (for example by taking the prompt down{canTakeDown ? <> with <Link href={`/prompts/${report.promptId}/takedown`}>the takedown page</Link></> : null}, or asking for changes). Dismiss means no action is needed. Both need a note; the creator does not see it.
          </p>
          <form action={resolveReportAction} className="form decision">
            <input type="hidden" name="target" value={report.reportId} />
            <input type="hidden" name="expected" value={report.updatedAt.toISOString()} />
            <label className="field">
              <span>Resolution note (required, up to {NOTE_MAX} characters)</span>
              <textarea name="note" rows={4} maxLength={NOTE_MAX} required />
            </label>
            <div className="actions">
              <SubmitButton name="status" value="actioned">Mark as actioned</SubmitButton>
              <SubmitButton name="status" value="dismissed">Dismiss</SubmitButton>
            </div>
          </form>
        </>
      ) : null}
    </section>
  );
}
