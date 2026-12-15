import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { can } from "@/lib/auth/permissions";
import { formatMoney } from "@/lib/format";
import { DECISION_NOTICES, REVIEW_ERRORS } from "@/lib/review/decision";
import { isOverdue, parseQueueFilters, queueQuery, waitingLabel } from "@/lib/review/queue";
import { requireStaff } from "@/lib/server/auth/staff";
import { listHubNames, listQueue } from "@/lib/server/review";

export const metadata: Metadata = { title: "Review queue" };

export default async function ReviewQueuePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const staff = await requireStaff();
  if (!can(staff.role, "review.decide")) notFound();

  const params = await searchParams;
  const filters = parseQueueFilters(params);
  const [{ rows, next }, hubs] = await Promise.all([listQueue(filters), listHubNames()]);
  const now = new Date();
  const notice = typeof params.notice === "string" && params.notice in DECISION_NOTICES ? DECISION_NOTICES[params.notice as keyof typeof DECISION_NOTICES] : undefined;
  const error = typeof params.error === "string" && params.error in REVIEW_ERRORS ? REVIEW_ERRORS[params.error as keyof typeof REVIEW_ERRORS] : undefined;
  const base = { kind: filters.kind, access: filters.access, hub: filters.hub };

  return (
    <section className="page">
      <span className="eyebrow">REVIEW</span>
      <h1>Review queue</h1>
      <p className="muted">Submitted prompts, oldest first. Open one to read it and decide.</p>
      {notice ? <p className="form-notice">{notice}</p> : null}
      {error ? (
        <p role="alert" className="form-error">
          {error}
        </p>
      ) : null}

      <form method="get" className="filters">
        <label className="field">
          <span>Type</span>
          <select name="kind" defaultValue={filters.kind}>
            <option value="all">New and updates</option>
            <option value="new">New prompts</option>
            <option value="update">Updates</option>
          </select>
        </label>
        <label className="field">
          <span>Price</span>
          <select name="access" defaultValue={filters.access}>
            <option value="all">Free and paid</option>
            <option value="free">Free</option>
            <option value="paid">Paid</option>
          </select>
        </label>
        <label className="field">
          <span>Hub</span>
          <select name="hub" defaultValue={filters.hub ?? ""}>
            <option value="">All hubs</option>
            {hubs.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="button">
          Filter
        </button>
      </form>

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Prompt</th>
              <th scope="col">Type</th>
              <th scope="col">Hub</th>
              <th scope="col">Price</th>
              <th scope="col">Creator</th>
              <th scope="col">Waiting</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.revisionId}>
                <td>
                  <Link href={`/review/${row.revisionId}`} prefetch={false}>
                    {row.title}
                  </Link>
                  <span className="muted small"> v{row.version}</span>
                </td>
                <td>{row.isUpdate ? "Update" : "New"}</td>
                <td>{row.hubName ?? "-"}</td>
                <td>{row.access === "paid" ? formatMoney(row.priceMinor, row.currency) : "Free"}</td>
                <td>
                  {row.ownerHandle ? `@${row.ownerHandle}` : "-"}
                  {row.ownerBanned ? <span className="tag-warn"> banned</span> : null}
                  {row.earlierDecisions > 0 ? <span className="muted small"> · {row.earlierDecisions} earlier decisions</span> : null}
                </td>
                <td className={isOverdue(row.submittedAt, now) ? "overdue" : undefined}>{waitingLabel(row.submittedAt, now)}</td>
              </tr>
            ))}
            {rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="muted">
                  Nothing is waiting for review.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      {next ? (
        <p>
          <Link href={`/review${queueQuery(base, next)}`} className="link-button">
            Next page
          </Link>
        </p>
      ) : null}
    </section>
  );
}
