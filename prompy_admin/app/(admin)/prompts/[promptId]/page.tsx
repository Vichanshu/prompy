import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { auditHref } from "@/lib/audit/filters";
import { can } from "@/lib/auth/permissions";
import { formatDateTime, formatMoney } from "@/lib/format";
import { availablePromptActions, PROMPT_NOTICES } from "@/lib/prompts/actions";
import { displayStatus, STATUS_LABEL } from "@/lib/prompts/filters";
import { TestRecords } from "@/components/test-records";
import { canRecordTest, TEST_NOTICES } from "@/lib/labels/rules";
import { messageFor } from "@/lib/review/decision";
import { SEARCH_NOTICES } from "@/lib/search/run";
import { requireStaff } from "@/lib/server/auth/staff";
import { STAFF_ERRORS } from "@/lib/server/auth/staff-admin";
import { promptSales } from "@/lib/server/orders";
import { getPrompt, getPromptParts } from "@/lib/server/prompts";
import { listLog } from "@/lib/server/search";
import { labelsForPrompt, testsForPrompt } from "@/lib/server/tests";
import { parseSearchFilters } from "@/lib/search/filters";
import { reindexOneAction } from "../../search/actions";
import { SubmitButton } from "@/components/submit-button";
import { mayActOnOwn } from "@/lib/auth/roles";

export const metadata: Metadata = { title: "Prompt", referrer: "no-referrer" };

const UUID = /^[0-9a-f-]{36}$/i;
const DECISION: Record<string, string> = { approve: "Approved", request_changes: "Changes requested", reject: "Rejected" };

export default async function PromptPage({
  params,
  searchParams,
}: {
  params: Promise<{ promptId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const staff = await requireStaff();
  if (!can(staff.role, "prompt.view")) notFound();
  const { promptId } = await params;
  if (!UUID.test(promptId)) notFound();
  const prompt = await getPrompt(promptId);
  if (!prompt) notFound();
  const isOwnPrompt = prompt.ownerId !== null && prompt.ownerId === staff.prompyUserId && !mayActOnOwn(staff.role);
  const parts = await getPromptParts(promptId, { hideReports: isOwnPrompt });
  const sales = can(staff.role, "commerce.view") ? await promptSales(promptId) : null;
  const indexLog = can(staff.role, "search.operate") ? (await listLog(parseSearchFilters({}), promptId, 8)).rows : [];
  const [labels, tests] = await Promise.all([labelsForPrompt(promptId), testsForPrompt(promptId)]);
  const query = await searchParams;
  const notice = messageFor(query.notice, { ...PROMPT_NOTICES, ...SEARCH_NOTICES, ...TEST_NOTICES });
  const error = messageFor(query.error, STAFF_ERRORS);
  const available = availablePromptActions(
    { userId: staff.prompyUserId, role: staff.role },
    { promptId, ownerId: prompt.ownerId, status: prompt.status, staffTakedown: prompt.staffTakedown, visibility: prompt.visibility, hasLiveVersion: !!prompt.publishedRevisionId },
  );
  const waiting = parts.revisions.find((revision) => revision.state === "submitted");
  const price = prompt.access === "paid" ? formatMoney(prompt.priceMinor, prompt.currency) : "Free";

  return (
    <section className="page review">
      <p><Link href="/prompts" className="link-button">Back to prompts</Link></p>
      <span className="eyebrow">PROMPT</span>
      <h1>{prompt.title ?? prompt.slug}</h1>
      <p className="muted">{prompt.slug} · {prompt.promptId}</p>
      {notice ? <p role="status" className="form-notice">{notice}</p> : null}
      {error ? <p role="alert" className="form-error">{error}</p> : null}
      {prompt.ownerBanned ? <p className="form-error">The creator is banned, so this prompt is unlisted.</p> : null}

      <h2>Listing</h2>
      <dl className="facts">
        <div><dt>Status</dt><dd>{STATUS_LABEL[displayStatus(prompt.status, prompt.staffTakedown)]}{prompt.visibility === "private" ? " (private)" : ""}</dd></div>
        <div><dt>Creator</dt><dd>{prompt.ownerId ? <Link href={`/users/${prompt.ownerId}`}>{prompt.ownerHandle ? `@${prompt.ownerHandle}` : prompt.ownerId}</Link> : "Account deleted"}</dd></div>
        <div><dt>Type</dt><dd>{prompt.type}</dd></div>
        <div><dt>Hub</dt><dd>{prompt.hubName ?? "-"}</dd></div>
        <div><dt>Price</dt><dd>{price}</dd></div>
        <div><dt>Stars</dt><dd>{prompt.starCount}</dd></div>
        <div><dt>Published</dt><dd>{prompt.publishedAt ? formatDateTime(prompt.publishedAt) : "-"}</dd></div>
        <div><dt>Created</dt><dd>{formatDateTime(prompt.createdAt)}</dd></div>
        <div><dt>Sample content</dt><dd>{prompt.isSeed ? "Yes" : "No"}</dd></div>
        {prompt.staffTakedown ? <div><dt>Takedown reason</dt><dd className="break">{prompt.archiveReason ?? "-"}</dd></div> : null}
      </dl>

      <h2>Actions</h2>
      <p>
        {available.takedown ? <Link href={`/prompts/${promptId}/takedown`} className="button danger">Take down</Link> : null}{" "}
        {available.restore ? <Link href={`/prompts/${promptId}/restore`} className="button">Restore</Link> : null}
        {!available.takedown && !available.restore ? <span className="muted">No takedown or restore is available for this prompt in its current state.</span> : null}
      </p>
      {waiting ? (
        <p>
          Version {waiting.version} is waiting for review.{" "}
          {can(staff.role, "review.decide") ? <Link href={`/review/${waiting.revisionId}`}>Open it on the review page</Link> : null}
        </p>
      ) : null}

      <h2>Versions</h2>
      {parts.revisions.length === 0 ? <p className="muted">No versions.</p> : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr><th scope="col">Version</th><th scope="col">State</th><th scope="col">Title</th><th scope="col">Submitted</th><th scope="col">Approved</th></tr>
            </thead>
            <tbody>
              {parts.revisions.map((revision) => (
                <tr key={revision.revisionId}>
                  <td>v{revision.version}{revision.isLive ? " (live)" : ""}</td>
                  <td>{revision.state}</td>
                  <td className="break">{revision.title}</td>
                  <td className="nowrap">{revision.submittedAt ? formatDateTime(revision.submittedAt) : "-"}</td>
                  <td className="nowrap">{revision.approvedAt ? formatDateTime(revision.approvedAt) : "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2>Review decisions</h2>
      {parts.decisions.length === 0 ? <p className="muted">No decisions yet.</p> : (
        <ul className="plain-list">
          {parts.decisions.map((decision, index) => (
            <li key={index} className="break">
              v{decision.version} · {DECISION[decision.decision] ?? decision.decision} by {decision.reviewerHandle ? `@${decision.reviewerHandle}` : "a reviewer"} · {formatDateTime(decision.createdAt)}
              {decision.noteToAuthor ? <><br />To the author: {decision.noteToAuthor}</> : null}
              {decision.internalNote ? <><br />Internal note: {decision.internalNote}</> : null}
            </li>
          ))}
        </ul>
      )}

      <TestRecords promptId={promptId} back="prompt" labels={labels} tests={tests} canRecord={canRecordTest(can(staff.role, "test.record"), prompt.ownerId, staff.prompyUserId, staff.role)} />

      <h2>Reports</h2>
      {isOwnPrompt ? (
        <p className="muted">Reports on your own prompt are hidden from you, a reviewer, to protect reporters. An admin sees them.</p>
      ) : parts.reports.length === 0 ? <p className="muted">No reports.</p> : (
        <ul className="plain-list">
          {parts.reports.map((report, index) => (
            <li key={index} className="break">
              {report.reason} · {report.status} · {report.reporterHandle ? `@${report.reporterHandle}` : "unknown"} · {formatDateTime(report.createdAt)}
              {report.details ? <><br />{report.details}</> : null}
              {report.resolutionNote ? <><br />Resolution: {report.resolutionNote}</> : null}
            </li>
          ))}
        </ul>
      )}

      <h2>Search index</h2>
      {parts.search.length === 0 ? <p className="muted">Not indexed (only published public prompts are).</p> : (
        <ul className="plain-list">
          {parts.search.map((row) => (
            <li key={row.model}>{row.model}: {row.isCurrent ? "up to date" : row.embeddedAt ? "out of date" : "not embedded yet"}{row.jobStatus ? ` · job ${row.jobStatus}` : ""}</li>
          ))}
        </ul>
      )}

      {can(staff.role, "search.operate") ? (
        <>
          {indexLog.length > 0 ? (
            <ul className="plain-list">
              {indexLog.map((row) => (
                <li key={row.id}>{formatDateTime(row.createdAt)} · {row.model} · {row.outcome} · {row.runSource}{row.error ? ` · ${row.error}` : ""}</li>
              ))}
            </ul>
          ) : null}
          <form action={reindexOneAction} className="actions-row">
            <input type="hidden" name="target" value={promptId} />
            <SubmitButton>Re-index this prompt</SubmitButton>
            {can(staff.role, "search.force") ? <Link href={`/search/reindex?target=${promptId}`} className="link-button">Force re-index…</Link> : null}
            <Link href={`/search?tab=log&q=${encodeURIComponent(prompt.slug)}`} className="link-button">Full log</Link>
          </form>
        </>
      ) : null}

      {sales ? (
        <>
          <h2>Sales and access</h2>
          <p>
            {sales.orders} live order{sales.orders === 1 ? "" : "s"} · {sales.paid} paid · {sales.activeAccess} active access grant{sales.activeAccess === 1 ? "" : "s"}
            {sales.revokedAccess ? ` · ${sales.revokedAccess} revoked` : ""}
            {sales.tests ? ` · ${sales.tests} test order${sales.tests === 1 ? "" : "s"}, not counted` : ""}
          </p>
          <p>Paid in total: {sales.revenue.length ? sales.revenue.map((r) => formatMoney(r.amountMinor, r.currency)).join(" · ") : "nothing yet"}</p>
          <p><Link href={`/orders?prompt=${encodeURIComponent(prompt.slug)}`}>This prompt&apos;s orders</Link></p>
        </>
      ) : null}

      <h2>Audit trail</h2>
      <p><Link href={auditHref("prompt", promptId)}>Actions staff took on this prompt</Link></p>
    </section>
  );
}
