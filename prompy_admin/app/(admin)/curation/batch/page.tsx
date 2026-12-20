import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { publishAction } from "../actions";
import { SubmitButton } from "@/components/submit-button";
import { can } from "@/lib/auth/permissions";
import { CURATION_NOTICES, CURATION_STATUSES, STATUS_LABELS, type CurationStatus } from "@/lib/curation/rules";
import { formatDateTime } from "@/lib/format";
import { messageFor } from "@/lib/review/decision";
import { requireStaff } from "@/lib/server/auth/staff";
import { STAFF_ERRORS } from "@/lib/server/auth/staff-admin";
import { BATCH_PAGE, getCounts, listBatch, listPublishers } from "@/lib/server/curation";

export const metadata: Metadata = { title: "Curation lists" };

const one = (value: string | string[] | undefined) => (typeof value === "string" ? value : undefined);

/** Everything that has been decided, by outcome. The Accepted list is where an admin publishes. */
export default async function CurationBatchPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const staff = await requireStaff();
  if (!can(staff.role, "curation.review")) notFound();

  const params = await searchParams;
  const wanted = (CURATION_STATUSES as readonly string[]).includes(one(params.status) ?? "") ? (one(params.status) as CurationStatus) : "accepted";
  const notice = messageFor(params.notice, CURATION_NOTICES);
  const error = messageFor(params.error, STAFF_ERRORS);
  const mayPublish = can(staff.role, "curation.publish");

  const pageNumber = Math.min(10_000, Math.max(1, Math.floor(Number(one(params.page))) || 1));
  const [rows, counts, publishers] = await Promise.all([listBatch(wanted, pageNumber), getCounts(), wanted === "accepted" && mayPublish ? listPublishers() : Promise.resolve([])]);
  const total = counts.byStatus[wanted];

  return (
    <section className="page curation">
      <span className="eyebrow">CURATION</span>
      <h1>{STATUS_LABELS[wanted]}</h1>
      <nav className="status-strip" aria-label="Curation lists">
        <Link href="/curation">Back to review</Link>
        {CURATION_STATUSES.filter((status) => status !== "pending").map((status) => (
          <Link key={status} href={`/curation/batch?status=${status}`} className={status === wanted ? "strip-active" : undefined}>
            {STATUS_LABELS[status]} <strong>{counts.byStatus[status]}</strong>
          </Link>
        ))}
      </nav>
      {notice ? <p className="form-notice">{notice}</p> : null}
      {error ? (
        <p role="alert" className="form-error">
          {error}
        </p>
      ) : null}

      {wanted === "accepted" ? (
        mayPublish ? (
          <form action={publishAction} className="form publish-box">
            <h2>Publish the accepted prompts</h2>
            <p className="muted">
              Each one becomes a normal, public prompt of the account you choose, with its source and licence shown. This goes live on Prompy straight away.
              Up to 50 are published at a time. One that cannot be published stays here with the reason.
            </p>
            {publishers.length === 0 ? (
              <p className="form-error">No official account exists yet. Mark one as official on the Users page first.</p>
            ) : (
              <>
                <label className="field">
                  <span>Publish as</span>
                  <select name="ownerId" required defaultValue="">
                    <option value="" disabled>
                      Choose an official account…
                    </option>
                    {publishers.map((publisher) => (
                      <option key={publisher.userId} value={publisher.userId}>
                        @{publisher.handle} ({publisher.displayName})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="check">
                  <input type="checkbox" name="confirm" value="yes" required /> I have checked these prompts are ready to go public.
                </label>
                <SubmitButton className="button accept-button" pendingText="Publishing…" disabled={total === 0}>
                  Publish {Math.min(total, 50)} accepted {total === 1 ? "prompt" : "prompts"}
                </SubmitButton>
              </>
            )}
          </form>
        ) : (
          <p className="muted">An admin publishes the accepted prompts. You can still open one to change it or send it back.</p>
        )
      ) : null}

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Prompt</th>
              <th scope="col">Source</th>
              <th scope="col">Hub</th>
              <th scope="col">Decided</th>
              {wanted === "published" ? <th scope="col">Published</th> : null}
              <th scope="col">Note</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>
                  <Link href={`/curation?item=${row.id}`} prefetch={false}>
                    {row.title}
                  </Link>
                  {row.publishError ? <div className="form-error small">Could not publish: {row.publishError}</div> : null}
                </td>
                <td>
                  {row.sourceName} <span className="muted small">{row.license}</span>
                </td>
                <td>{row.hubName ?? "-"}</td>
                <td>
                  {row.decidedByHandle ? `@${row.decidedByHandle}` : "-"}
                  {row.decidedAt ? <span className="muted small"> · {formatDateTime(row.decidedAt)}</span> : null}
                </td>
                {wanted === "published" ? <td>{row.publishedAt ? formatDateTime(row.publishedAt) : "-"}</td> : null}
                <td>{row.decisionNote ?? ""}</td>
              </tr>
            ))}
            {rows.length === 0 ? (
              <tr>
                <td colSpan={wanted === "published" ? 6 : 5} className="muted">
                  Nothing here.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      {total > BATCH_PAGE ? (
        <nav className="status-strip" aria-label="Pages">
          {pageNumber > 1 ? <Link href={`/curation/batch?status=${wanted}&page=${pageNumber - 1}`}>{wanted === "accepted" ? "Earlier" : "Newer"}</Link> : null}
          <span className="muted small">
            Page {pageNumber} of {Math.ceil(total / BATCH_PAGE)} ({total} prompts, {wanted === "accepted" ? "oldest first, failed ones last" : "newest first"})
          </span>
          {pageNumber * BATCH_PAGE < total ? <Link href={`/curation/batch?status=${wanted}&page=${pageNumber + 1}`}>{wanted === "accepted" ? "Later" : "Older"}</Link> : null}
        </nav>
      ) : null}
    </section>
  );
}
