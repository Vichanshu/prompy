import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { can } from "@/lib/auth/permissions";
import { formatDateTime, formatMoney } from "@/lib/format";
import { displayStatus, parsePromptFilters, promptQuery, SEARCH_MAX, STATUS_FILTERS, STATUS_LABEL } from "@/lib/prompts/filters";
import { requireStaff } from "@/lib/server/auth/staff";
import { listPromptHubs, listPrompts } from "@/lib/server/prompts";
import { SubmitButton } from "@/components/submit-button";
import { FilterForm } from "@/components/filter-form";

export const metadata: Metadata = { title: "Prompts" };

export default async function PromptsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const staff = await requireStaff();
  if (!can(staff.role, "prompt.view")) notFound();
  const filters = parsePromptFilters(await searchParams);
  const [{ rows, next }, hubs] = await Promise.all([listPrompts(filters), listPromptHubs()]);

  return (
    <section className="page">
      <span className="eyebrow">PROMPTS</span>
      <h1>Prompts</h1>
      <p className="muted">Every prompt in every state, newest first. No prompt text is shown here.</p>
      <FilterForm>
        <label className="field">
          <span>Search (title, slug, creator handle or id)</span>
          <input type="search" name="q" defaultValue={filters.q ?? ""} maxLength={SEARCH_MAX} autoComplete="off" />
        </label>
        <label className="field">
          <span>Status</span>
          <select name="status" defaultValue={filters.status ?? ""}>
            <option value="">Any</option>
            {STATUS_FILTERS.map((status) => (
              <option key={status} value={status}>{STATUS_LABEL[status]}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Visibility</span>
          <select name="visibility" defaultValue={filters.visibility ?? ""}>
            <option value="">Any</option>
            <option value="public">Public</option>
            <option value="private">Private</option>
          </select>
        </label>
        <label className="field">
          <span>Price</span>
          <select name="access" defaultValue={filters.access ?? ""}>
            <option value="">Any</option>
            <option value="free">Free</option>
            <option value="paid">Paid</option>
          </select>
        </label>
        <label className="field">
          <span>Hub</span>
          <select name="hub" defaultValue={filters.hub ?? ""}>
            <option value="">Any</option>
            {hubs.map((hub) => (
              <option key={hub} value={hub}>{hub}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Sample content</span>
          <select name="seed" defaultValue={filters.seed ?? ""}>
            <option value="">Any</option>
            <option value="yes">Sample only</option>
            <option value="no">Not sample</option>
          </select>
        </label>
        <label className="field">
          <span>Creator banned</span>
          <select name="ownerBanned" defaultValue={filters.ownerBanned ? "yes" : ""}>
            <option value="">Any</option>
            <option value="yes">Banned now</option>
          </select>
        </label>
        <SubmitButton pendingText="Loading…">Filter</SubmitButton>
      </FilterForm>

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Prompt</th>
              <th scope="col">Creator</th>
              <th scope="col">Status</th>
              <th scope="col">Price</th>
              <th scope="col">Stars</th>
              <th scope="col">Published</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((prompt) => (
              <tr key={prompt.promptId}>
                <td className="break">
                  <Link href={`/prompts/${prompt.promptId}`} prefetch={false}>{prompt.title ?? prompt.slug}</Link>
                  <span className="muted"> {prompt.slug}</span>
                  {prompt.isSeed ? <span className="muted"> · sample</span> : null}
                </td>
                <td>{prompt.ownerHandle ? `@${prompt.ownerHandle}` : "-"}{prompt.ownerBanned ? " (banned)" : ""}</td>
                <td>{STATUS_LABEL[displayStatus(prompt.status, prompt.staffTakedown)]}{prompt.visibility === "private" ? " · private" : ""}</td>
                <td>{prompt.access === "paid" ? formatMoney(prompt.priceMinor, prompt.currency) : "Free"}</td>
                <td>{prompt.starCount}</td>
                <td className="nowrap">{prompt.publishedAt ? formatDateTime(prompt.publishedAt) : "-"}</td>
              </tr>
            ))}
            {rows.length === 0 ? (
              <tr><td colSpan={6} className="muted">No prompts match.</td></tr>
            ) : null}
          </tbody>
        </table>
      </div>
      {next ? (
        <p><Link href={`/prompts${promptQuery(filters, next)}`} className="link-button">Next 50</Link></p>
      ) : null}
    </section>
  );
}
