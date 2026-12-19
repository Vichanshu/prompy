import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { can } from "@/lib/auth/permissions";
import { messageFor } from "@/lib/review/decision";
import { hasFreshCode, requireStaff } from "@/lib/server/auth/staff";
import { STAFF_ERRORS } from "@/lib/server/auth/staff-admin";
import { getTag } from "@/lib/server/taxonomy";
import { deleteTagAction } from "../../actions";
import { SubmitButton } from "@/components/submit-button";

export const metadata: Metadata = { title: "Delete tag", referrer: "no-referrer" };

const ID = /^[0-9a-f-]{36}$/i;

export default async function DeleteTagPage({ params, searchParams }: { params: Promise<{ tagId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const staff = await requireStaff();
  if (!can(staff.role, "taxonomy.delete")) notFound();
  const { tagId } = await params;
  if (!ID.test(tagId)) notFound();
  const tag = await getTag(tagId);
  if (!tag) notFound();
  const error = messageFor((await searchParams).error, STAFF_ERRORS);
  const fresh = hasFreshCode(staff);
  const here = `/tags/${tag.tagId}/delete`;

  return (
    <section className="page review">
      <p><Link href={`/tags/${tag.tagId}`} className="link-button">Back to the tag</Link></p>
      <span className="eyebrow">DELETE TAG</span>
      <h1>Delete {tag.name}</h1>
      <p className="muted">/tags/{tag.slug} · {tag.revisions} version{tag.revisions === 1 ? "" : "s"} use it</p>
      {error ? <p role="alert" className="form-error">{error}</p> : null}
      {!fresh ? (
        <p className="form-notice">
          This needs a fresh code. <Link href={`/step-up?next=${encodeURIComponent(here)}`}>Confirm with an emailed code</Link> first.
        </p>
      ) : null}
      <h2>What happens</h2>
      <ul className="plain-list">
        <li>The tag is removed for good. If a creator types it again later, a new tag is made.</li>
        <li>If any prompt version uses it, the database refuses and nothing changes.</li>
      </ul>
      <form action={deleteTagAction} className="form decision">
        <input type="hidden" name="id" value={tag.tagId} />
        <input type="hidden" name="expected" value={tag.name} />
        <label className="check">
          <input type="checkbox" name="confirm" value="yes" required /> Delete this tag.
        </label>
        <SubmitButton className="button danger" disabled={!fresh}>Delete tag</SubmitButton>
      </form>
    </section>
  );
}
