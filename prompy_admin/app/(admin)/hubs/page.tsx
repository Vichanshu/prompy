import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { can } from "@/lib/auth/permissions";
import { messageFor } from "@/lib/review/decision";
import { requireStaff } from "@/lib/server/auth/staff";
import { STAFF_ERRORS } from "@/lib/server/auth/staff-admin";
import { listHubRequests, listHubs } from "@/lib/server/taxonomy";
import { HUB_IMAGES, TAXONOMY_NOTICES } from "@/lib/taxonomy/rules";
import { createHubAction } from "./actions";
import { HubNameField } from "@/components/hub-name-field";
import { HubRequests } from "@/components/hub-requests";
import { SubmitButton } from "@/components/submit-button";

export const metadata: Metadata = { title: "Hubs" };

export default async function HubsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const staff = await requireStaff();
  if (!can(staff.role, "taxonomy.manage")) notFound();
  const query = await searchParams;
  const [hubs, requests] = await Promise.all([listHubs(), listHubRequests()]);
  const typedName = typeof query.name === "string" ? query.name.trim().slice(0, 60) : "";
  const error = messageFor(query.error, STAFF_ERRORS);
  const notice = messageFor(query.notice, TAXONOMY_NOTICES);

  return (
    <section className="page">
      <span className="eyebrow">HUBS</span>
      <h1>Hubs</h1>
      <p className="muted">The categories on the app&apos;s Hubs page. Changes show on the next page load. A hidden hub keeps its prompts but loses its links.</p>
      {notice ? <p role="status" className="form-notice">{notice}</p> : null}
      {error ? <p role="alert" className="form-error">{error}</p> : null}

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Order</th>
              <th scope="col">Hub</th>
              <th scope="col">Web address</th>
              <th scope="col">Shown</th>
              <th scope="col">Used by</th>
            </tr>
          </thead>
          <tbody>
            {hubs.map((hub) => (
              <tr key={hub.hubId}>
                <td>{hub.sortOrder}</td>
                <td className="break"><Link href={`/hubs/${hub.hubId}`} prefetch={false}>{hub.name}</Link></td>
                <td className="break">/hubs/{hub.slug}</td>
                <td>{hub.isActive ? "Shown" : "Hidden"}</td>
                <td>{hub.publishedPrompts} published, {hub.revisions} version{hub.revisions === 1 ? "" : "s"}</td>
              </tr>
            ))}
            {hubs.length === 0 ? <tr><td colSpan={5} className="muted">No hubs yet.</td></tr> : null}
          </tbody>
        </table>
      </div>

      <HubRequests open={requests.open} openTotal={requests.openTotal} decided={requests.decided} />

      <h2 id="add-hub">Add a hub</h2>
      <form action={createHubAction} className="form">
        <label className="field">
          <span>Name (1 to 60 characters)</span>
          <HubNameField prefill={typedName} />
        </label>
        <label className="field">
          <span>Web address (optional: made from the name; type one when the name has no Latin letters. It can never change)</span>
          <input type="text" name="slug" maxLength={60} pattern="[a-z0-9]+(-[a-z0-9]+)*" autoComplete="off" />
        </label>
        <label className="field">
          <span>Description (up to 300 characters)</span>
          <textarea name="description" rows={3} maxLength={300} />
        </label>
        <label className="field">
          <span>Picture</span>
          <select name="imageKey" defaultValue="">
            <option value="">Default artwork</option>
            {HUB_IMAGES.map((image) => <option key={image} value={image}>{image}</option>)}
          </select>
        </label>
        <label className="field">
          <span>Sort order (0 to 9999, lower first)</span>
          <input type="number" name="sortOrder" min={0} max={9999} defaultValue={100} required />
        </label>
        <label className="field">
          <span>Shown in the app</span>
          <select name="active" defaultValue="true">
            <option value="true">Shown</option>
            <option value="false">Hidden</option>
          </select>
        </label>
        <SubmitButton>Add hub</SubmitButton>
      </form>
    </section>
  );
}
