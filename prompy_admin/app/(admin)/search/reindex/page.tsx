import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { UsageBar } from "@/components/usage-bar";
import { can } from "@/lib/auth/permissions";
import { messageFor } from "@/lib/review/decision";
import { hasFreshCode, requireStaff } from "@/lib/server/auth/staff";
import { STAFF_ERRORS } from "@/lib/server/auth/staff-admin";
import { getBudgetUsed } from "@/lib/server/search";
import { reindexBulkAction } from "../actions";
import { SubmitButton } from "@/components/submit-button";

export const metadata: Metadata = { title: "Re-index", referrer: "no-referrer" };

const UUID = /^[0-9a-f-]{36}$/i;

export default async function ReindexPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const staff = await requireStaff();
  if (!can(staff.role, "search.force")) notFound();
  const query = await searchParams;
  const raw = Array.isArray(query.target) ? query.target[0] : query.target;
  const target = raw === "all" || (raw && UUID.test(raw)) ? raw : "all";
  const error = messageFor(query.error, STAFF_ERRORS);
  const fresh = hasFreshCode(staff);
  const used = await getBudgetUsed();
  const here = `/search/reindex?target=${target}`;

  return (
    <section className="page review">
      <p><Link href={target === "all" ? "/search" : `/prompts/${target}`} className="link-button">Back</Link></p>
      <span className="eyebrow">RE-INDEX</span>
      <h1>{target === "all" ? "Re-index every prompt" : "Re-index this prompt"}</h1>
      {error ? <p role="alert" className="form-error">{error}</p> : null}
      {!fresh ? <p className="form-notice">This needs a fresh code. <Link href={`/step-up?next=${encodeURIComponent(here)}`}>Confirm with an emailed code</Link> first.</p> : null}
      <UsageBar used={used} label="Embedding budget today" now={new Date()} />
      <h2>What happens</h2>
      <ul className="plain-list">
        <li>Jobs are queued and run after searches, once a day, or when you press Run now. Nothing runs inside this request.</li>
        <li>Without the force option, only prompts that lack a current vector are queued.</li>
        <li>With force, the existing vectors are dropped and embedded again with both models. Search for those prompts is keyword-only until they finish, and it spends part of today&apos;s budget.</li>
      </ul>
      <form action={reindexBulkAction} className="form decision">
        <input type="hidden" name="target" value={target} />
        <label className="field">
          <span>Mode</span>
          <select name="force" defaultValue="no">
            <option value="no">Only what is missing or stale</option>
            <option value="yes">Force: drop and embed again</option>
          </select>
        </label>
        <label className="check"><input type="checkbox" name="confirm" value="yes" required /> I understand this uses part of the daily budget.</label>
        <SubmitButton className="button danger" disabled={!fresh}>Queue re-index</SubmitButton>
      </form>
    </section>
  );
}
