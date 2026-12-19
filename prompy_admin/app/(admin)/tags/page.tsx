import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { can } from "@/lib/auth/permissions";
import { messageFor } from "@/lib/review/decision";
import { requireStaff } from "@/lib/server/auth/staff";
import { STAFF_ERRORS } from "@/lib/server/auth/staff-admin";
import { listTags } from "@/lib/server/taxonomy";
import { parseTagFilters, TAG_KINDS, tagQuery, TAXONOMY_NOTICES } from "@/lib/taxonomy/rules";
import { SubmitButton } from "@/components/submit-button";
import { FilterForm } from "@/components/filter-form";

export const metadata: Metadata = { title: "Tags" };

export default async function TagsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const staff = await requireStaff();
  if (!can(staff.role, "taxonomy.manage")) notFound();
  const query = await searchParams;
  const filters = parseTagFilters(query);
  const { rows, next } = await listTags(filters);
  const error = messageFor(query.error, STAFF_ERRORS);
  const notice = messageFor(query.notice, TAXONOMY_NOTICES);

  return (
    <section className="page">
      <span className="eyebrow">TAGS</span>
      <h1>Tags</h1>
      <p className="muted">Tags are made by creators in the editor. Here you can fix a display name (same web address) or delete a tag nothing uses. The kind is never changed.</p>
      {notice ? <p role="status" className="form-notice">{notice}</p> : null}
      {error ? <p role="alert" className="form-error">{error}</p> : null}
      <FilterForm>
        <label className="field">
          <span>Search (name or web address)</span>
          <input type="search" name="q" defaultValue={filters.q ?? ""} maxLength={80} autoComplete="off" />
        </label>
        <label className="field">
          <span>Kind</span>
          <select name="kind" defaultValue={filters.kind ?? ""}>
            <option value="">Any</option>
            {TAG_KINDS.map((kind) => <option key={kind} value={kind}>{kind}</option>)}
          </select>
        </label>
        <label className="field">
          <span>Use</span>
          <select name="unused" defaultValue={filters.unused ? "yes" : ""}>
            <option value="">Any</option>
            <option value="yes">Unused only</option>
          </select>
        </label>
        <SubmitButton pendingText="Loading…">Filter</SubmitButton>
      </FilterForm>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Tag</th>
              <th scope="col">Web address</th>
              <th scope="col">Kind</th>
              <th scope="col">Used by</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((tag) => (
              <tr key={tag.tagId}>
                <td className="break"><Link href={`/tags/${tag.tagId}`} prefetch={false}>{tag.name}</Link></td>
                <td className="break">/tags/{tag.slug}</td>
                <td>{tag.kind}</td>
                <td>{tag.publishedPrompts} published, {tag.revisions} version{tag.revisions === 1 ? "" : "s"}</td>
              </tr>
            ))}
            {rows.length === 0 ? <tr><td colSpan={4} className="muted">No tags match.</td></tr> : null}
          </tbody>
        </table>
      </div>
      {next ? <p><Link href={`/tags${tagQuery(filters, next)}`} className="link-button">Next 50</Link></p> : null}
    </section>
  );
}
