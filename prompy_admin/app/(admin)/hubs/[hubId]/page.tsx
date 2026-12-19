import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { can } from "@/lib/auth/permissions";
import { formatDateTime } from "@/lib/format";
import { messageFor } from "@/lib/review/decision";
import { requireStaff } from "@/lib/server/auth/staff";
import { STAFF_ERRORS } from "@/lib/server/auth/staff-admin";
import { getHub } from "@/lib/server/taxonomy";
import { HUB_IMAGES, TAXONOMY_NOTICES } from "@/lib/taxonomy/rules";
import { updateHubAction } from "../actions";
import { SubmitButton } from "@/components/submit-button";

export const metadata: Metadata = { title: "Hub", referrer: "no-referrer" };

const ID = /^[0-9a-f-]{36}$/i;

export default async function HubPage({ params, searchParams }: { params: Promise<{ hubId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const staff = await requireStaff();
  if (!can(staff.role, "taxonomy.manage")) notFound();
  const { hubId } = await params;
  if (!ID.test(hubId)) notFound();
  const hub = await getHub(hubId);
  if (!hub) notFound();
  const query = await searchParams;
  const error = messageFor(query.error, STAFF_ERRORS);
  const notice = messageFor(query.notice, TAXONOMY_NOTICES);
  // A picture the form cannot offer (set outside this site) is shown, and kept unless changed.
  const knownImage = (HUB_IMAGES as readonly string[]).includes(hub.imageKey ?? "");

  return (
    <section className="page">
      <p><Link href="/hubs" className="link-button">Back to hubs</Link></p>
      <span className="eyebrow">HUB</span>
      <h1>{hub.name}</h1>
      <p className="muted">/hubs/{hub.slug} · {hub.publishedPrompts} published prompt{hub.publishedPrompts === 1 ? "" : "s"}, {hub.revisions} version{hub.revisions === 1 ? "" : "s"} · last changed {formatDateTime(hub.updatedAt)}</p>
      {notice ? <p role="status" className="form-notice">{notice}</p> : null}
      {error ? <p role="alert" className="form-error">{error}</p> : null}

      <form action={updateHubAction} className="form">
        <input type="hidden" name="id" value={hub.hubId} />
        <input type="hidden" name="expected" value={hub.updatedAt.toISOString()} />
        <label className="field">
          <span>Name (1 to 60 characters)</span>
          <input type="text" name="name" maxLength={60} defaultValue={hub.name} required />
        </label>
        <label className="field">
          <span>Description (up to 300 characters)</span>
          <textarea name="description" rows={3} maxLength={300} defaultValue={hub.description} />
        </label>
        <label className="field">
          <span>Picture</span>
          <select name="imageKey" defaultValue={knownImage ? (hub.imageKey ?? "") : ""}>
            <option value="">Default artwork</option>
            {HUB_IMAGES.map((image) => <option key={image} value={image}>{image}</option>)}
          </select>
        </label>
        {!knownImage && hub.imageKey ? <p className="muted">Its current picture, {hub.imageKey}, is not in the list. Saving clears it unless you choose another.</p> : null}
        <label className="field">
          <span>Sort order (0 to 9999, lower first)</span>
          <input type="number" name="sortOrder" min={0} max={9999} defaultValue={hub.sortOrder} required />
        </label>
        <label className="field">
          <span>Shown in the app</span>
          <select name="active" defaultValue={hub.isActive ? "true" : "false"}>
            <option value="true">Shown</option>
            <option value="false">Hidden (prompts keep it, links and the editor list stop showing it, search is refreshed)</option>
          </select>
        </label>
        <p className="muted">The web address cannot change.</p>
        <SubmitButton>Save</SubmitButton>
      </form>

      <h2>Delete</h2>
      <p className="muted">Only a hub no prompt version uses can be deleted. Otherwise hide it.</p>
      <p><Link href={`/hubs/${hub.hubId}/delete`} className="link-button">Delete this hub…</Link></p>
    </section>
  );
}
