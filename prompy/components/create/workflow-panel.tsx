"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Clock, Send, Undo2 } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { sectionHref } from "@/lib/dashboard/sections";
import type { DraftWorkflow } from "@/lib/drafts/types";
import { discardOwnUpdate, submitOwnPrompt, withdrawOwnPrompt, type ActionResult } from "@/lib/library/client";
import { describeMissing } from "@/lib/library/readiness";
import { STAGE_LABEL } from "@/lib/library/types";

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

/**
 * Where this prompt is in the publishing workflow, the reviewer's note when
 * changes were requested, and the next step: submit, resubmit, withdraw or
 * discard an update. Submitting saves first, so what is reviewed is what is
 * on screen. The server re-checks everything.
 */
export function WorkflowPanel({
  promptId,
  workflow,
  save,
  onBusy,
}: {
  promptId: string | null;
  workflow: DraftWorkflow | null;
  /** Saves the form; resolves to the saved workflow, or null when saving failed. */
  save?: () => Promise<DraftWorkflow | null>;
  /** Locks the form from before the save until the action settles, so nothing typed meanwhile is lost. */
  onBusy?: (busy: boolean) => void;
}) {
  const router = useRouter();
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [discardOpen, setDiscardOpen] = useState(false);

  const inReview = workflow?.revisionState === "submitted";
  const resubmit = workflow?.revisionState === "changes_requested";
  const isUpdate = workflow?.isUpdate ?? false;
  const takenDown = workflow?.takenDown ?? false;
  const done = sectionHref(isUpdate ? "published" : "drafts");

  const run = async (action: (current: DraftWorkflow) => Promise<ActionResult>, afterward: string | null) => {
    if (busy.current || !promptId) return;
    busy.current = true;
    setPending(true);
    onBusy?.(true);
    setMessage("");
    const current = save ? await save() : workflow;
    const result: ActionResult = current
      ? await action(current)
      : { ok: false, message: "Your changes are not saved yet. Check the form, then try again." };
    busy.current = false;
    setPending(false);
    if (!result.ok) {
      onBusy?.(false);
      setMessage(result.missing?.length ? `Add ${describeMissing(result.missing)} first.` : result.message);
      return;
    }
    // Success leaves the form locked: the page moves on or reloads.
    if (afterward) router.push(afterward);
    router.refresh();
  };

  const status = !workflow
    ? "New draft"
    : takenDown
      ? "Taken down by Prompy staff"
    : inReview
      ? isUpdate
        ? "Update in review"
        : "In review"
      : isUpdate
        ? resubmit
          ? "Update: changes requested"
          : "Update in progress"
        : STAGE_LABEL[workflow.stage];

  return (
    <section className="form-card workflow-panel" aria-labelledby="workflow-heading">
      <div className="workflow-panel-top">
        <div>
          <span className="eyebrow">PUBLISHING</span>
          <h2 id="workflow-heading">{status}</h2>
        </div>
      </div>
      {takenDown && (
        <p className="workflow-text">
          This prompt can&apos;t be changed while it is taken down. You can still withdraw or discard an open update.
        </p>
      )}
      {isUpdate && !takenDown && (
        <p className="workflow-text">
          The live version stays listed until a reviewer approves this update. Price changes also wait for approval.
        </p>
      )}
      {!workflow && <p className="workflow-text">Drafts are private. Save, then submit it for review when it is ready.</p>}
      {workflow && !inReview && !resubmit && !takenDown && (
        <p className="workflow-text">
          A reviewer checks every prompt before it is listed. You can withdraw it until they decide.
        </p>
      )}
      {inReview && (
        <p className="workflow-text">
          <Clock size={15} aria-hidden="true" /> Locked while a reviewer looks at it. Withdraw it to make changes.
        </p>
      )}
      {workflow?.note && (
        <div className="review-note">
          <b>Reviewer&apos;s note, {day(workflow.note.at)}</b>
          <p>{workflow.note.text}</p>
        </div>
      )}
      {workflow && !inReview && !takenDown && workflow.missing.length > 0 && (
        <p className="workflow-text" id="workflow-missing">
          Before submitting, add {describeMissing(workflow.missing)}.
        </p>
      )}
      <div className="workflow-actions">
        {inReview ? (
          <button
            type="button"
            className="button button-outline"
            disabled={pending}
            onClick={() => run((current) => withdrawOwnPrompt(promptId ?? "", current.revisionId), null)}
          >
            <Undo2 size={16} aria-hidden="true" /> Withdraw from review
          </button>
        ) : takenDown ? null : (
          <button
            type="button"
            className="button button-dark"
            disabled={pending || !promptId}
            aria-describedby={workflow?.missing.length ? "workflow-missing" : undefined}
            onClick={() => run((current) => submitOwnPrompt(promptId ?? "", current.revisionId), done)}
          >
            <Send size={16} aria-hidden="true" /> {resubmit ? "Save and resubmit" : "Save and submit for review"}
          </button>
        )}
        {isUpdate && !inReview && workflow && (
          <button
            type="button"
            className="button button-outline"
            disabled={pending}
            onClick={() => setDiscardOpen(true)}
          >
            Discard update
          </button>
        )}
      </div>
      <ConfirmDialog
        open={discardOpen}
        title="Discard this update?"
        confirmLabel="Discard update"
        pendingLabel="Discarding…"
        pending={pending}
        tone="danger"
        onCancel={() => {
          if (!pending) setDiscardOpen(false);
        }}
        onConfirm={() => {
          if (!workflow || busy.current || !promptId) return;
          void (async () => {
            busy.current = true;
            setPending(true);
            const result = await discardOwnUpdate(promptId, workflow.revisionId);
            busy.current = false;
            setPending(false);
            if (!result.ok) {
              setDiscardOpen(false);
              setMessage(result.message);
              return;
            }
            setDiscardOpen(false);
            router.push(done);
          })();
        }}
      >
        <p>Your unpublished edits will be removed. The live version stays as it is.</p>
      </ConfirmDialog>
      <p role="status" className="form-error workflow-text">
        {message}
      </p>
    </section>
  );
}
