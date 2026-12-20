"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { DraftFields, DraftRecord, DraftSummary, DraftWorkflow } from "@/lib/drafts/types";
import { AccessSection } from "./access-section";
import { DraftsList } from "./drafts-list";
import { EditorTabs, type EditorView } from "./editor-tabs";
import { ExampleSection } from "./example-section";
import { FoundationsSection } from "./foundations-section";
import { PreviewPanel } from "./preview-panel";
import { PromptSection } from "./prompt-section";
import { SaveBar } from "./save-bar";
import type { EditorOptions } from "./types";
import { useDraftEditor } from "./use-draft-editor";
import { WorkflowPanel } from "./workflow-panel";

const summaryOf = (draft: DraftRecord): DraftSummary => ({
  id: draft.id,
  title: draft.fields.title,
  access: draft.fields.access,
  updatedAt: draft.updatedAt,
});

/** The create/edit screen: Edit and Preview tabs, a save bar, and the drafts list beside it. */
export function DraftEditor({
  initial,
  initialDrafts,
  options,
}: {
  initial: { id: string | null; fields: DraftFields; workflow: DraftWorkflow | null };
  initialDrafts: DraftSummary[];
  options: EditorOptions;
}) {
  const router = useRouter();
  // Kept here, above the tabs, so switching to Preview and back does not forget it.
  const [openedPaid] = useState(initial.fields.access === "paid");
  const [drafts, setDrafts] = useState(initialDrafts);
  const [view, setView] = useState<EditorView>("edit");
  const [workflow, setWorkflow] = useState(initial.workflow);
  // True while a submission saves and sends: the form is read-only meanwhile.
  const [submitting, setSubmitting] = useState(false);
  // The latest saved workflow, read right after a save (state would lag a render).
  const workflowRef = useRef(initial.workflow);
  const { fields, errors, state, dirty, draftId, update, saveNow, lastIssue, pauseAutosave, resumeAutosave } = useDraftEditor({ ...initial, revisionId: initial.workflow?.revisionId ?? null }, (saved) => {
    workflowRef.current = saved.workflow;
    setWorkflow(saved.workflow);
    // An update is not a draft: the drafts list shows drafts only.
    if (!saved.workflow.isUpdate) {
      setDrafts((current) => [summaryOf(saved), ...current.filter((item) => item.id !== saved.id)]);
    }
  });
  const sectionProps = { fields, errors, update };

  // Links in the drafts list never throw away unsaved edits without asking.
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const [savingLeave, setSavingLeave] = useState(false);
  const [leaveError, setLeaveError] = useState("");

  const guard = (href: string) => (event: { preventDefault: () => void }) => {
    // The open draft's own link keeps this editor mounted: nothing is lost, so
    // nothing is asked and autosave is never left paused.
    if (!dirty || (draftId !== null && href === `/create?edit=${draftId}`)) return;
    event.preventDefault();
    // No autosave may finish behind the decision being made here.
    pauseAutosave();
    setLeaveError("");
    setPendingHref(href);
  };
  const closeLeave = () => {
    setPendingHref(null);
    setLeaveError("");
    resumeAutosave();
  };

  return (
    <div className="editor-layout">
      <ConfirmDialog
        open={pendingHref !== null}
        title="Leave this draft?"
        cancelLabel="Keep editing"
        confirmLabel="Save & switch"
        pendingLabel="Saving…"
        pending={savingLeave}
        error={leaveError}
        tone="primary"
        secondaryAction={{
          label: "Discard changes",
          tone: "danger",
          onClick: () => {
            const target = pendingHref;
            setPendingHref(null);
            if (target) router.push(target);
          },
        }}
        onCancel={() => {
          if (!savingLeave) closeLeave();
        }}
        onConfirm={() => {
          if (!pendingHref) return;
          const target = pendingHref;
          void (async () => {
            setSavingLeave(true);
            const ok = await saveNow();
            setSavingLeave(false);
            if (ok) {
              setPendingHref(null);
              router.push(target);
            } else {
              // Stay on this draft so the problem can be read and fixed.
              setLeaveError(lastIssue() || "This draft could not be saved.");
            }
          })();
        }}
      >
        <p>
          You have unsaved edits in this draft. Save them before switching, or discard them. Anything
          already saved, including by autosave, is kept.
        </p>
      </ConfirmDialog>
      <div className="editor-main">
        <form
          className="editor-form"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void saveNow();
          }}
        >
          <fieldset className="editor-fieldset" disabled={submitting} aria-busy={submitting}>
            <EditorTabs view={view} onChange={setView}>
              {view === "preview" ? (
                <PreviewPanel fields={fields} hubName={options.hubs.find((hub) => hub.slug === fields.hub)?.name} />
              ) : (
                <>
                  <FoundationsSection {...sectionProps} options={options} />
                  <PromptSection {...sectionProps} />
                  <ExampleSection {...sectionProps} options={options} />
                  <AccessSection
                    {...sectionProps}
                    eligibility={options.paid}
                    keepsPaid={openedPaid || Boolean(workflow?.livePaid)}
                  />
                </>
              )}
            </EditorTabs>
            <SaveBar state={state} dirty={dirty} />
          </fieldset>
        </form>
        <WorkflowPanel
          promptId={draftId}
          workflow={workflow}
          save={async () => ((await saveNow()) ? workflowRef.current : null)}
          onBusy={setSubmitting}
        />
      </div>
      <aside className="editor-aside">
        <DraftsList drafts={drafts} currentId={draftId} guard={guard} />
      </aside>
    </div>
  );
}
