import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { can } from "@/lib/auth/permissions";
import { TestRecords } from "@/components/test-records";
import { canRecordTest, TEST_NOTICES } from "@/lib/labels/rules";
import { STAFF_ERRORS } from "@/lib/server/auth/staff-admin";
import { labelsForPrompt, testsForPrompt } from "@/lib/server/tests";
import { changedFields, priceChanged, readPlaceholders } from "@/lib/review/changes";
import { GENERIC_ERRORS, messageFor, NOTE_MAX } from "@/lib/review/decision";
import { collapseDiff, diffLines, hasChanges } from "@/lib/review/diff";
import { formatDateTime, formatMoney } from "@/lib/format";
import { requireStaff } from "@/lib/server/auth/staff";
import { getDetail, getReviewContext, readBodies, type BodyPart } from "@/lib/server/review";
import { approveAction, rejectAction, requestChangesAction } from "../actions";
import { SubmitButton } from "@/components/submit-button";
import { mayActOnOwn } from "@/lib/auth/roles";

export const metadata: Metadata = { title: "Review a prompt", referrer: "no-referrer" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function Text({ title, value }: { title: string; value: string | null }) {
  if (!value) return null;
  return (
    <div className="review-field">
      <h3>{title}</h3>
      <p className="plain-text">{value}</p>
    </div>
  );
}

function Diff({ label, before, after }: { label: string; before: string; after: string }) {
  const lines = diffLines(before, after);
  if (lines === null) {
    // Too long for the line diff: show both versions in full so the live text is never hidden.
    return (
      <div className="review-field">
        <h3>{label}</h3>
        <p className="muted">Too long to compare line by line. Both versions are shown in full.</p>
        <h4>Live version</h4>
        <pre className="prompt-text">{before || "(empty)"}</pre>
        <h4>This version</h4>
        <pre className="prompt-text">{after || "(empty)"}</pre>
      </div>
    );
  }
  if (!hasChanges(lines)) return <p className="muted">{label}: unchanged.</p>;
  return (
    <div className="review-field">
      <h3>{label}</h3>
      <div className="diff" role="group" aria-label={`Changes to ${label}`}>
        {collapseDiff(lines).map((block, index) =>
          block.kind === "skipped" ? (
            <p key={index} className="diff-skip">
              {block.count} unchanged lines
            </p>
          ) : (
            block.lines.map((line, i) => (
              <p key={`${index}-${i}`} className={`diff-line diff-${line.kind}`}>
                <span aria-hidden="true">{line.kind === "add" ? "+" : line.kind === "remove" ? "-" : " "}</span>
                <span className="sr-only">{line.kind === "add" ? "Added: " : line.kind === "remove" ? "Removed: " : ""}</span>
                {line.text || " "}
              </p>
            ))
          ),
        )}
      </div>
    </div>
  );
}

const bodyOf = (parts: BodyPart[], variantModel?: string | null) =>
  parts.find((part) => (variantModel ? part.modelName === variantModel : part.kind !== "variant" && !part.modelName))?.body ?? "";

export default async function ReviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ revisionId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const staff = await requireStaff();
  if (!can(staff.role, "review.decide")) notFound();
  const { revisionId } = await params;
  if (!UUID.test(revisionId)) notFound();

  const detail = await getDetail(revisionId);
  if (!detail) notFound();
  const query = await searchParams;
  const error = messageFor(query.error, { ...STAFF_ERRORS, ...GENERIC_ERRORS });
  const notice = messageFor(query.notice, TEST_NOTICES);
  const [labels, tests] = await Promise.all([labelsForPrompt(detail.promptId), testsForPrompt(detail.promptId)]);

  const context = await getReviewContext(detail);
  const mayRead = can(staff.role, "prompt.read_text");
  // Each read writes an audit entry (revision.body_view).
  const bodies = mayRead ? await readBodies(detail.revisionId, staff.prompyUserId) : [];
  const live = detail.liveRevisionId && detail.state === "submitted" ? await getDetail(detail.liveRevisionId) : null;
  const liveBodies = mayRead && live ? await readBodies(live.revisionId, staff.prompyUserId) : [];
  const liveVariants = live ? (await getReviewContext(live)).variants : [];

  const waiting = detail.state === "submitted";
  // The submission this page shows; each decision is bound to it, so a version submitted again since is refused as stale.
  const submittedAt = detail.submittedAt?.toISOString() ?? "";
  const own = detail.ownerId === staff.prompyUserId && !mayActOnOwn(staff.role);
  const placeholders = readPlaceholders(detail.placeholders);
  const changes = live ? changedFields(live, detail) : [];
  const priceIsChanged = detail.isUpdate && priceChanged({ access: detail.currentAccess, priceMinor: detail.currentPriceMinor, currency: detail.currentCurrency }, detail);
  const price = detail.access === "paid" ? formatMoney(detail.priceMinor, detail.currency) : "Free";

  return (
    <section className="page review">
      <p>
        <Link href="/review" className="link-button">
          Back to the queue
        </Link>
      </p>
      <span className="eyebrow">{detail.isUpdate ? "UPDATE" : "NEW PROMPT"}</span>
      <h1>{detail.title}</h1>
      <p className="muted">
        Version {detail.version} · {detail.slug} · submitted {formatDateTime(detail.submittedAt)}
        {!waiting ? ` · already ${detail.state}` : ""}
      </p>
      {notice ? <p role="status" className="form-notice">{notice}</p> : null}
      {error ? (
        <p role="alert" className="form-error">
          {error}
        </p>
      ) : null}
      {detail.ownerBanned ? <p className="form-error">The creator is banned. Their prompts should not be published.</p> : null}

      <h2>Details</h2>
      <dl className="facts">
        <div><dt>Creator</dt><dd>{detail.ownerHandle ? `@${detail.ownerHandle}` : "-"}</dd></div>
        <div><dt>Hub</dt><dd>{detail.hubName ?? "-"}</dd></div>
        <div><dt>Tags</dt><dd>{detail.tags || "-"}</dd></div>
        <div><dt>Language</dt><dd>{detail.language}</dd></div>
        <div><dt>Best model</dt><dd>{detail.bestModel ?? "-"}</dd></div>
        <div><dt>Type</dt><dd>{detail.type}</dd></div>
        <div>
          <dt>Price</dt>
          <dd>
            {price}
            {priceIsChanged ? ` (now ${detail.currentAccess === "paid" ? formatMoney(detail.currentPriceMinor, detail.currentCurrency) : "Free"}: this update changes the price)` : ""}
          </dd>
        </div>
      </dl>
      <Text title="Summary" value={detail.summary} />
      <Text title="Intended use" value={detail.intendedUse} />
      <Text title="Requirements" value={detail.requirements} />
      <Text title="Usage instructions" value={detail.usageInstructions} />
      <Text title="Limitations" value={detail.limitations} />
      <Text title="Attribution" value={detail.attribution} />
      <Text title="Locked preview (public teaser)" value={detail.lockedPreview} />

      {placeholders.length > 0 ? (
        <>
          <h3>Placeholders</h3>
          <ul className="plain-list">
            {placeholders.map((item) => (
              <li key={item.key}>
                <code>{item.key}</code> {item.label}
                {item.hint ? ` · ${item.hint}` : ""}
                {item.example ? ` · e.g. ${item.example}` : ""}
              </li>
            ))}
          </ul>
        </>
      ) : null}

      <h2>Prompt text</h2>
      {mayRead ? (
        <>
          <p className="muted small">Opening this page was recorded in the audit log. Shown as plain text.</p>
          <pre className="prompt-text">{bodyOf(bodies) || "(no main text)"}</pre>
          {context.variants.map((variant) => (
            <div key={variant.variantId} className="review-field">
              <h3>
                {variant.modelName}
                {variant.isRecommended ? " (best)" : ""}
              </h3>
              <pre className="prompt-text">{bodyOf(bodies, variant.modelName) || "(no text)"}</pre>
            </div>
          ))}
        </>
      ) : (
        <p className="muted">Your role cannot read prompt text.</p>
      )}

      {context.examples.length > 0 ? (
        <>
          <h2>Examples</h2>
          {context.examples.map((example) => (
            <div key={example.exampleId} className="review-field">
              <h3>
                {example.sampleInputLabel ?? "Example"}
                {example.modelName ? ` · ${example.modelName}` : ""}
              </h3>
              {example.sampleInput ? <p className="plain-text">Input: {example.sampleInput}</p> : null}
              <p className="plain-text">{example.output}</p>
              {example.outputUrl ? <p className="muted small">Links to: {example.outputUrl}</p> : null}
              {example.outputImageUrl ? <p className="muted small">Image: {example.outputImageUrl}</p> : null}
            </div>
          ))}
        </>
      ) : null}

      {live ? (
        <>
          <h2>Changes since the live version (v{live.version})</h2>
          {changes.length === 0 ? <p className="muted">No change to the details.</p> : null}
          {changes.map((change) => (
            <div key={change.label} className="review-field">
              <h3>{change.label}</h3>
              <p className="plain-text diff-remove-text">Before: {change.before}</p>
              <p className="plain-text diff-add-text">After: {change.after}</p>
            </div>
          ))}
          {mayRead ? (
            <>
              <Diff label="Main prompt text" before={bodyOf(liveBodies)} after={bodyOf(bodies)} />
              {context.variants.map((variant) => (
                <Diff key={variant.variantId} label={`${variant.modelName} text`} before={bodyOf(liveBodies, variant.modelName)} after={bodyOf(bodies, variant.modelName)} />
              ))}
              {liveVariants
                .filter((old) => !context.variants.some((variant) => variant.modelName === old.modelName))
                .map((old) => (
                  <p key={old.variantId} className="muted">Removed variant: {old.modelName}</p>
                ))}
            </>
          ) : null}
        </>
      ) : null}

      <TestRecords promptId={detail.promptId} back="review" labels={labels} tests={tests} selectedRevisionId={detail.revisionId} canRecord={canRecordTest(can(staff.role, "test.record"), detail.ownerId, staff.prompyUserId, staff.role)} />

      <h2>Possible duplicates</h2>
      {context.duplicates.length === 0 ? (
        <p className="muted">No other prompt has identical text.</p>
      ) : (
        <ul className="plain-list">
          {context.duplicates.map((dup) => (
            <li key={`${dup.slug}-${dup.version}`}>
              {dup.title} (v{dup.version}, {dup.status}, {dup.state}) by {dup.ownerHandle ? `@${dup.ownerHandle}` : "unknown"} · {dup.slug}
            </li>
          ))}
        </ul>
      )}

      <h2>Creator</h2>
      {context.creator ? (
        <p className="plain-text">
          @{context.creator.handle} ({context.creator.displayName}){context.creator.isOfficial ? ", official" : ""} · member since{" "}
          {formatDateTime(context.creator.memberSince).slice(0, 10)} · {context.creator.publishedPrompts} published of {context.creator.allPrompts} prompts · decisions on their work:{" "}
          {context.creator.approvals} approved, {context.creator.changesRequested} sent back, {context.creator.rejections} rejected
        </p>
      ) : (
        <p className="muted">No profile.</p>
      )}
      {context.history.length > 0 ? (
        <>
          <h3>Earlier decisions on this prompt</h3>
          <ul className="plain-list">
            {context.history.map((row, index) => (
              <li key={index}>
                v{row.version} · {row.decision.replace("_", " ")} · {formatDateTime(row.createdAt)}
                {row.noteToAuthor ? ` · to author: ${row.noteToAuthor}` : ""}
                {row.internalNote ? ` · internal: ${row.internalNote}` : ""}
              </li>
            ))}
          </ul>
        </>
      ) : null}

      <h2>Decision</h2>
      {!waiting ? (
        <p className="muted">This version is no longer waiting for review.</p>
      ) : own ? (
        <p className="form-error">This is your own prompt. Another reviewer or an admin has to decide it.</p>
      ) : (
        <div className="decisions">
          <form action={approveAction} className="form decision">
            <input type="hidden" name="revisionId" value={detail.revisionId} />
            <input type="hidden" name="submittedAt" value={submittedAt} />
            {detail.promptStatus === "archived" ? <p className="muted">The owner archived this prompt. Approving keeps it unlisted.</p> : null}
            <h3>Approve</h3>
            <label className="field">
              <span>Note to the author (optional)</span>
              <textarea name="note" rows={3} maxLength={NOTE_MAX} />
            </label>
            <SubmitButton>
              {detail.promptStatus === "archived" ? "Approve" : "Approve and publish"}
            </SubmitButton>
          </form>

          <form action={requestChangesAction} className="form decision">
            <input type="hidden" name="revisionId" value={detail.revisionId} />
            <input type="hidden" name="submittedAt" value={submittedAt} />
            <h3>Request changes</h3>
            <label className="field">
              <span>Note to the author (required)</span>
              <textarea name="note" rows={3} maxLength={NOTE_MAX} required />
            </label>
            <label className="field">
              <span>Internal note (staff only, optional)</span>
              <textarea name="internalNote" rows={2} maxLength={NOTE_MAX} />
            </label>
            <SubmitButton>
              Send back
            </SubmitButton>
          </form>

          <form action={rejectAction} className="form decision">
            <input type="hidden" name="revisionId" value={detail.revisionId} />
            <input type="hidden" name="submittedAt" value={submittedAt} />
            <h3>Reject</h3>
            <label className="field">
              <span>Note to the author (required)</span>
              <textarea name="note" rows={3} maxLength={NOTE_MAX} required />
            </label>
            <label className="field">
              <span>Internal note (staff only, optional)</span>
              <textarea name="internalNote" rows={2} maxLength={NOTE_MAX} />
            </label>
            <label className="check">
              <input type="checkbox" name="confirm" value="yes" required /> I understand a rejection is final.
            </label>
            <SubmitButton className="button danger-button">
              Reject
            </SubmitButton>
          </form>
        </div>
      )}
    </section>
  );
}
