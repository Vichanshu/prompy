import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { can } from "@/lib/auth/permissions";
import { messageFor } from "@/lib/review/decision";
import { hasFreshCode, requireStaff } from "@/lib/server/auth/staff";
import { STAFF_ERRORS } from "@/lib/server/auth/staff-admin";
import { getHub } from "@/lib/server/taxonomy";
import { deleteHubAction } from "../../actions";
import { SubmitButton } from "@/components/submit-button";

export const metadata: Metadata = { title: "Delete hub", referrer: "no-referrer" };

const ID = /^[0-9a-f-]{36}$/i;

export default async function DeleteHubPage({ params, searchParams }: { params: Promise<{ hubId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const staff = await requireStaff();
  if (!can(staff.role, "taxonomy.delete")) notFound();
  const { hubId } = await params;
  if (!ID.test(hubId)) notFound();
  const hub = await getHub(hubId);
  if (!hub) notFound();
  const error = messageFor((await searchParams).error, STAFF_ERRORS);
  const fresh = hasFreshCode(staff);
  const here = `/hubs/${hub.hubId}/delete`;

  return (
    <section className="page review">
      <p><Link href={`/hubs/${hub.hubId}`} className="link-button">Back to the hub</Link></p>
      <span className="eyebrow">DELETE HUB</span>
      <h1>Delete {hub.name}</h1>
      <p className="muted">/hubs/{hub.slug} · {hub.revisions} version{hub.revisions === 1 ? "" : "s"} use it</p>
      {error ? <p role="alert" className="form-error">{error}</p> : null}
      {!fresh ? (
        <p className="form-notice">
          This needs a fresh code. <Link href={`/step-up?next=${encodeURIComponent(here)}`}>Confirm with an emailed code</Link> first.
        </p>
      ) : null}
      <h2>What happens</h2>
      <ul className="plain-list">
        <li>The hub and its web address are removed for good. This cannot be undone.</li>
        <li>If any prompt version, published or draft, uses it, the database refuses and nothing changes. Hide it instead.</li>
      </ul>
      <form action={deleteHubAction} className="form decision">
        <input type="hidden" name="id" value={hub.hubId} />
        <input type="hidden" name="expected" value={hub.updatedAt.toISOString()} />
        <label className="check">
          <input type="checkbox" name="confirm" value="yes" required /> Delete this hub.
        </label>
        <SubmitButton className="button danger" disabled={!fresh}>Delete hub</SubmitButton>
      </form>
    </section>
  );
}
