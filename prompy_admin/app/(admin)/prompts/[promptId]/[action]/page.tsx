import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { can } from "@/lib/auth/permissions";
import { availablePromptActions, REASON_MAX } from "@/lib/prompts/actions";
import { displayStatus, STATUS_LABEL } from "@/lib/prompts/filters";
import { messageFor } from "@/lib/review/decision";
import { hasFreshCode, requireStaff } from "@/lib/server/auth/staff";
import { STAFF_ERRORS } from "@/lib/server/auth/staff-admin";
import { getPrompt, getTakedownVersion } from "@/lib/server/prompts";
import { restoreAction, takedownAction } from "../../actions";
import { SubmitButton } from "@/components/submit-button";

export const metadata: Metadata = { title: "Confirm", referrer: "no-referrer" };

const UUID = /^[0-9a-f-]{36}$/i;

export default async function ConfirmPage({
  params,
  searchParams,
}: {
  params: Promise<{ promptId: string; action: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const staff = await requireStaff();
  const { promptId, action } = await params;
  if (!UUID.test(promptId) || (action !== "takedown" && action !== "restore")) notFound();
  if (!can(staff.role, action === "takedown" ? "prompt.takedown" : "prompt.restore")) notFound();
  const prompt = await getPrompt(promptId);
  if (!prompt) notFound();

  const available = availablePromptActions(
    { userId: staff.prompyUserId, role: staff.role },
    { promptId, ownerId: prompt.ownerId, status: prompt.status, staffTakedown: prompt.staffTakedown, visibility: prompt.visibility, hasLiveVersion: !!prompt.publishedRevisionId },
  );
  const allowed = action === "takedown" ? available.takedown : available.restore;
  const error = messageFor((await searchParams).error, STAFF_ERRORS);
  const fresh = hasFreshCode(staff);
  const takedownVersion = action === "restore" && allowed ? await getTakedownVersion(staff.prompyUserId, promptId) : null;
  const here = `/prompts/${promptId}/${action}`;

  return (
    <section className="page review">
      <p><Link href={`/prompts/${promptId}`} className="link-button">Back to the prompt</Link></p>
      <span className="eyebrow">{action === "takedown" ? "TAKE DOWN" : "RESTORE"}</span>
      <h1>{action === "takedown" ? "Take down" : "Restore"} {prompt.title ?? prompt.slug}</h1>
      <p className="muted">{STATUS_LABEL[displayStatus(prompt.status, prompt.staffTakedown)]} · {prompt.ownerHandle ? `@${prompt.ownerHandle}` : "creator unknown"}</p>
      {error ? <p role="alert" className="form-error">{error}</p> : null}
      {!fresh ? (
        <p className="form-notice">
          This needs a fresh code. <Link href={`/step-up?next=${encodeURIComponent(here)}`}>Confirm with an emailed code</Link> first; what you typed here is not kept.
        </p>
      ) : null}
      {!allowed ? <p className="form-error">This action is not available for this prompt in its current state.</p> : null}

      {allowed && action === "takedown" ? (
        <>
          <h2>What happens</h2>
          <ul className="plain-list">
            <li>The prompt is no longer listed anywhere in the app: not on public pages, in search or in collections.</li>
            <li>The creator sees your reason in their library, and cannot list it again or update it. Only an admin can restore it.</li>
            <li>Nothing is deleted. Buyers cannot open it while it is taken down (they keep reading only when an owner archives their own prompt), and their purchase records are kept.</li>
            <li>A version waiting for review stays in the review queue.</li>
          </ul>
          <form action={takedownAction} className="form decision">
            <input type="hidden" name="target" value={promptId} />
            <label className="field">
              <span>Reason the creator will see (required, up to {REASON_MAX} characters)</span>
              <textarea name="reason" rows={3} maxLength={REASON_MAX} required />
            </label>
            <label className="check">
              <input type="checkbox" name="confirm" value="yes" required /> I understand the effects above.
            </label>
            <SubmitButton className="button danger" disabled={!fresh}>Take this prompt down</SubmitButton>
          </form>
        </>
      ) : null}

      {allowed && action === "restore" ? (
        <>
          <h2>What happens</h2>
          <ul className="plain-list">
            <li>The prompt is listed again with its approved version, under the usual rules (a banned creator&apos;s prompts stay unlisted).</li>
            <li>The takedown reason is cleared from the prompt and kept in the audit log.</li>
          </ul>
          <form action={restoreAction} className="form decision">
            <input type="hidden" name="target" value={promptId} />
            <input type="hidden" name="takedownVersion" value={takedownVersion ?? ""} />
            <label className="check">
              <input type="checkbox" name="confirm" value="yes" required /> List this prompt again.
            </label>
            <SubmitButton disabled={!fresh}>Restore this prompt</SubmitButton>
          </form>
        </>
      ) : null}
    </section>
  );
}
