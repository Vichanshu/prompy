import Link from "next/link";

import { SubmitButton } from "@/components/submit-button";
import { formatDateTime } from "@/lib/format";
import type { HubRequestRow } from "@/lib/server/taxonomy";
import { resolveHubRequestAction } from "@/app/(admin)/hubs/actions";

/**
 * Members' requests for a new hub. Accepting only marks the request: the admin adds the hub
 * with the form below (the link fills in the name). Declining needs a note the member sees.
 */
export function HubRequests({ open, openTotal, decided }: { open: HubRequestRow[]; openTotal: number; decided: HubRequestRow[] }) {
  return (
    <section className="hub-requests" aria-labelledby="hub-requests-heading">
      <h2 id="hub-requests-heading">Requests from members{openTotal ? ` (${openTotal} waiting)` : ""}</h2>
      <p className="muted">
        Members ask for a hub while choosing one for a prompt. Add the hub below, then mark the request accepted, or decline it with a short note
        that the member will see.
      </p>

      {open.length === 0 ? <p className="muted">No requests waiting.</p> : null}
      {openTotal > open.length ? <p className="muted">Showing the oldest {open.length} of {openTotal} waiting. The rest appear as these are decided.</p> : null}
      <ul className="hub-request-cards">
        {open.map((request) => (
          <li key={request.requestId} className="hub-request-card">
            <div className="hub-request-card-head">
              <strong>{request.name}</strong>
              <span className="muted">
                from {request.requesterHandle ? `@${request.requesterHandle}` : "a member"} · {formatDateTime(request.createdAt)}
                {request.sameNameOpen > 1 ? ` · ${request.sameNameOpen} members asked for this name` : ""}
              </span>
            </div>
            <p className="hub-request-reason">{request.reason}</p>
            {request.hubExists ? <p className="tag-warn">A hub with this name exists now. Mark the request accepted.</p> : null}
            <form action={resolveHubRequestAction} className="hub-request-form">
              <input type="hidden" name="id" value={request.requestId} />
              <input type="hidden" name="expected" value={request.updatedAt.toISOString()} />
              <label className="field">
                <span>Note for the member (needed to decline, up to 500 characters)</span>
                <textarea name="note" rows={2} maxLength={500} />
              </label>
              <div className="hub-request-buttons">
                {request.hubExists ? null : (
                  <Link className="button" href={`/hubs?name=${encodeURIComponent(request.name)}#add-hub`} prefetch={false}>
                    Add this hub
                  </Link>
                )}
                <SubmitButton name="decision" value="accepted" pendingText="Saving…">Mark accepted</SubmitButton>
                <SubmitButton name="decision" value="declined" className="button" pendingText="Declining…">Decline</SubmitButton>
              </div>
            </form>
          </li>
        ))}
      </ul>

      {decided.length ? (
        <>
          <h3>Recently decided</h3>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Result</th>
                  <th scope="col">By</th>
                  <th scope="col">Note</th>
                </tr>
              </thead>
              <tbody>
                {decided.map((request) => (
                  <tr key={request.requestId}>
                    <td className="break">{request.name}</td>
                    <td>{request.status === "accepted" ? "Accepted" : "Declined"}</td>
                    <td>{request.handledByHandle ? `@${request.handledByHandle}` : "staff"} · {formatDateTime(request.handledAt)}</td>
                    <td className="break">{request.resolutionNote ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </section>
  );
}
