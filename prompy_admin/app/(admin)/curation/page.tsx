import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { CurationCard } from "@/components/curation/curation-card";
import { EmptyState } from "@/components/empty-state";
import { FilterForm } from "@/components/filter-form";
import { SubmitButton } from "@/components/submit-button";
import { can } from "@/lib/auth/permissions";
import { CURATION_NOTICES, STATUS_LABELS } from "@/lib/curation/rules";
import { messageFor } from "@/lib/review/decision";
import { requireStaff } from "@/lib/server/auth/staff";
import { STAFF_ERRORS } from "@/lib/server/auth/staff-admin";
import { getCounts, getItem, listActiveHubs, listTagChoices, nextItem } from "@/lib/server/curation";

export const metadata: Metadata = { title: "Curation" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const one = (value: string | string[] | undefined) => (typeof value === "string" ? value : undefined);

/** One collected prompt at a time: edit it, then accept, reject or mark it for a second glance. The next one appears at once. */
export default async function CurationPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const staff = await requireStaff();
  if (!can(staff.role, "curation.review")) notFound();

  const params = await searchParams;
  const view = one(params.view) === "second_look" ? "second_look" : "pending";
  const source = one(params.source)?.slice(0, 80) || null;
  const itemId = one(params.item);
  const notice = messageFor(params.notice, CURATION_NOTICES);
  const error = messageFor(params.error, STAFF_ERRORS);

  const [counts, item] = await Promise.all([getCounts(), itemId ? (UUID.test(itemId) ? getItem(itemId) : Promise.resolve(null)) : nextItem(view, source)]);
  const [hubs, tagChoices] = item ? await Promise.all([listActiveHubs(), listTagChoices()]) : [[], []];
  const waiting = counts.byStatus.pending;

  return (
    <section className="page curation">
      <span className="eyebrow">CURATION</span>
      <h1>{view === "second_look" && !itemId ? "Second glance" : "Review collected prompts"}</h1>
      <p className="muted">
        Prompts collected from open-licence sources. Fix anything that needs fixing, then accept, reject or mark one for a second glance. Accepted prompts
        wait on the Accepted list until an admin publishes them.
      </p>

      <nav className="status-strip" aria-label="Curation lists">
        <Link href="/curation" className={view === "pending" && !itemId ? "strip-active" : undefined}>
          {STATUS_LABELS.pending} <strong>{counts.byStatus.pending}</strong>
        </Link>
        <Link href="/curation?view=second_look" className={view === "second_look" && !itemId ? "strip-active" : undefined}>
          {STATUS_LABELS.second_look} <strong>{counts.byStatus.second_look}</strong>
        </Link>
        <Link href="/curation/batch?status=accepted">
          {STATUS_LABELS.accepted} <strong>{counts.byStatus.accepted}</strong>
        </Link>
        <Link href="/curation/batch?status=rejected">
          {STATUS_LABELS.rejected} <strong>{counts.byStatus.rejected}</strong>
        </Link>
        <Link href="/curation/batch?status=published">
          {STATUS_LABELS.published} <strong>{counts.byStatus.published}</strong>
        </Link>
      </nav>

      {notice ? <p className="form-notice">{notice}</p> : null}
      {error ? (
        <p role="alert" className="form-error">
          {error}
        </p>
      ) : null}

      {!itemId && counts.sources.length > 1 ? (
        <FilterForm>
          <input type="hidden" name="view" value={view === "second_look" ? "second_look" : ""} />
          <label className="field">
            <span>Source</span>
            <select name="source" defaultValue={source ?? ""}>
              <option value="">All sources</option>
              {counts.sources.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <SubmitButton pendingText="Loading…">Show</SubmitButton>
        </FilterForm>
      ) : null}

      {item ? (
        <CurationCard key={item.id} item={item} hubs={hubs} tagChoices={tagChoices} view={view} source={source ?? ""} />
      ) : (
        <EmptyState title={itemId ? "That prompt was not found" : view === "second_look" ? "Nothing needs a second glance" : "Nothing is waiting"}>
          {itemId
            ? "It may have been removed."
            : waiting === 0 && view === "pending"
              ? "Every collected prompt has been reviewed. New ones appear here after the next import."
              : "Try another list above."}
        </EmptyState>
      )}
    </section>
  );
}
