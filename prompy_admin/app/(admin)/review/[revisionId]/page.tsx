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
import { getDetail, getReviewContext, hubSlugOf, readBodies, type BodyPart } from "@/lib/server/review";
import { ReviewContent } from "@/components/review/review-content";
import { approveAction, rejectAction, requestChangesAction } from "../actions";
import { SubmitButton } from "@/components/submit-button";
import { mayActOnOwn } from "@/lib/auth/roles";

export const metadata: Metadata = { title: "Review a prompt", referrer: "no-referrer" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One labelled line of the listing text. Nothing is shown for an empty value. */
function Row({ label, value }: { label: string; value: string | null }) {
  if (!value) return null;
  return (
    <div>
      <dt>{label}</dt>
      <dd className="plain-text">{value}</dd>
    </div>
  );
}

/** A section the reviewer can fold away; the count tells them whether it is worth opening. */
function Fold({ id, title, count, open = false, children }: { id?: string; title: string; count?: number | string; open?: boolean; children: React.ReactNode }) {
  return (
    <details className="rp-card rp-fold" id={id} open={open}>
      <summary>
        <span>{title}</span>
        {count !== undefined ? <em>{count}</em> : null}
      </summary>
      <div className="rp-fold-body">{children}</div>
    </details>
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
  const hubSlug = await hubSlugOf(detail.hubName);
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

  const kindChip = detail.isUpdate ? "Update" : "New prompt";
  return (
    <section className="page review rp">
      <header className="rp-head">
        <div className="rp-top">
          <Link href="/review" className="link-button">
            Back to the queue
          </Link>
          {waiting && !own ? (
            <a href="#decision" className="link-button">
              Jump to the decision
            </a>
          ) : null}
        </div>
        <div className="rp-chips">
          <span className="rp-chip rp-chip-strong">{kindChip}</span>
          <span className="rp-chip">v{detail.version}</span>
          <span className="rp-chip">{waiting ? "Waiting for review" : `Already ${detail.state}`}</span>
          <span className="rp-chip">{price}</span>
          {detail.hubName ? <span className="rp-chip">{detail.hubName}</span> : null}
          <span className="rp-chip">{detail.type}</span>
          <span className="rp-chip">{detail.language}</span>
        </div>
        <h1>{detail.title}</h1>
        <p className="muted small">
          {detail.ownerHandle ? `@${detail.ownerHandle}` : "Unknown creator"} · {detail.slug} · submitted {formatDateTime(detail.submittedAt)}
        </p>
      </header>

      {notice ? <p role="status" className="form-notice">{notice}</p> : null}
      {error ? (
        <p role="alert" className="form-error">
          {error}
        </p>
      ) : null}
      {detail.ownerBanned ? <p className="form-error">The creator is banned. Their prompts should not be published.</p> : null}

      <div className="rp-layout">
        <div className="rp-main">
          <ReviewContent
            main={bodyOf(bodies)}
            variants={context.variants.map((variant) => ({ modelName: variant.modelName, isRecommended: variant.isRecommended, text: bodyOf(bodies, variant.modelName) }))}
            examples={context.examples}
            hubSlug={hubSlug}
            mayRead={mayRead}
            paid={detail.access === "paid"}
            teaser={detail.lockedPreview}
          />

          <section className="rp-card" id="details" aria-label="The listing">
            <h2>The listing</h2>
            <dl className="rp-rows">
              <Row label="Summary" value={detail.summary} />
              <Row label="Intended use" value={detail.intendedUse} />
              <Row label="Requirements" value={detail.requirements} />
              <Row label="How to use" value={detail.usageInstructions} />
              <Row label="Limitations" value={detail.limitations} />
              <Row label="Attribution" value={detail.attribution} />
              <Row label="Public teaser" value={detail.access === "paid" && detail.lockedPreview ? "Shown above, under Prompt." : detail.lockedPreview} />
              <Row label="Tags" value={detail.tags || null} />
              {placeholders.length > 0 ? (
                <div>
                  <dt>Placeholders</dt>
                  <dd>
                    <ul className="plain-list">
                      {placeholders.map((item) => (
                        <li key={item.key}>
                          <code>{item.key}</code> {item.label}
                          {item.hint ? ` · ${item.hint}` : ""}
                          {item.example ? ` · e.g. ${item.example}` : ""}
                        </li>
                      ))}
                    </ul>
                  </dd>
                </div>
              ) : null}
            </dl>
          </section>

          {live ? (
            <Fold id="changes" title={`Changes since the live version (v${live.version})`} open>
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
            </Fold>
          ) : null}

          <Fold id="checks" title="Labels and test records" count={tests.length}>
            <TestRecords promptId={detail.promptId} back="review" labels={labels} tests={tests} selectedRevisionId={detail.revisionId} canRecord={canRecordTest(can(staff.role, "test.record"), detail.ownerId, staff.prompyUserId, staff.role)} />
          </Fold>

          <Fold title="Possible duplicates" count={context.duplicates.length} open={context.duplicates.length > 0}>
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
          </Fold>

          {context.history.length > 0 ? (
            <Fold title="Earlier decisions on this prompt" count={context.history.length}>
              <ul className="plain-list">
                {context.history.map((row, index) => (
                  <li key={index}>
                    v{row.version} · {row.decision.replace("_", " ")} · {formatDateTime(row.createdAt)}
                    {row.noteToAuthor ? ` · to author: ${row.noteToAuthor}` : ""}
                    {row.internalNote ? ` · internal: ${row.internalNote}` : ""}
                  </li>
                ))}
              </ul>
            </Fold>
          ) : null}
        </div>

        <aside className="rp-side" aria-label="Decision and context">
          <section className="rp-card" id="decision" aria-label="Decision">
            <h2>Decision</h2>
            {!waiting ? (
              <p className="muted">This version is no longer waiting for review.</p>
            ) : own ? (
              <p className="form-error">This is your own prompt. Another reviewer or an admin has to decide it.</p>
            ) : (
              <div className="rp-decisions">
                <details className="rp-choice" name="decision" open>
                  <summary>Approve</summary>
                  <form action={approveAction} className="form">
                    <input type="hidden" name="revisionId" value={detail.revisionId} />
                    <input type="hidden" name="submittedAt" value={submittedAt} />
                    {detail.promptStatus === "archived" ? <p className="muted">The owner archived this prompt. Approving keeps it unlisted.</p> : null}
                    <label className="field">
                      <span>Note to the author (optional)</span>
                      <textarea name="note" rows={3} maxLength={NOTE_MAX} />
                    </label>
                    <SubmitButton>{detail.promptStatus === "archived" ? "Approve" : "Approve and publish"}</SubmitButton>
                  </form>
                </details>

                <details className="rp-choice" name="decision">
                  <summary>Request changes</summary>
                  <form action={requestChangesAction} className="form">
                    <input type="hidden" name="revisionId" value={detail.revisionId} />
                    <input type="hidden" name="submittedAt" value={submittedAt} />
                    <label className="field">
                      <span>Note to the author (required)</span>
                      <textarea name="note" rows={3} maxLength={NOTE_MAX} required />
                    </label>
                    <label className="field">
                      <span>Internal note (staff only, optional)</span>
                      <textarea name="internalNote" rows={2} maxLength={NOTE_MAX} />
                    </label>
                    <SubmitButton>Send back</SubmitButton>
                  </form>
                </details>

                <details className="rp-choice" name="decision">
                  <summary>Reject</summary>
                  <form action={rejectAction} className="form">
                    <input type="hidden" name="revisionId" value={detail.revisionId} />
                    <input type="hidden" name="submittedAt" value={submittedAt} />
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
                    <SubmitButton className="button danger-button">Reject</SubmitButton>
                  </form>
                </details>
              </div>
            )}
          </section>

          <section className="rp-card" aria-label="At a glance">
            <h2>At a glance</h2>
            <dl className="rp-facts">
              <div><dt>Best model</dt><dd>{detail.bestModel ?? "-"}</dd></div>
              <div>
                <dt>Price</dt>
                <dd>
                  {price}
                  {priceIsChanged ? ` (now ${detail.currentAccess === "paid" ? formatMoney(detail.currentPriceMinor, detail.currentCurrency) : "Free"}: this update changes the price)` : ""}
                </dd>
              </div>
            </dl>
          </section>

          <section className="rp-card" aria-label="Creator">
            <h2>Creator</h2>
            {context.creator ? (
              <dl className="rp-facts">
                <div><dt>Account</dt><dd>@{context.creator.handle} ({context.creator.displayName}){context.creator.isOfficial ? ", official" : ""}</dd></div>
                <div><dt>Member since</dt><dd>{formatDateTime(context.creator.memberSince).slice(0, 10)}</dd></div>
                <div><dt>Prompts</dt><dd>{context.creator.publishedPrompts} published of {context.creator.allPrompts}</dd></div>
                <div><dt>Decisions</dt><dd>{context.creator.approvals} approved · {context.creator.changesRequested} sent back · {context.creator.rejections} rejected</dd></div>
              </dl>
            ) : (
              <p className="muted">No profile.</p>
            )}
          </section>
        </aside>
      </div>
    </section>
  );
}
