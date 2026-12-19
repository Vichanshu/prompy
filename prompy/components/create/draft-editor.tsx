"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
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
  const { fields, errors, state, dirty, draftId, update, saveNow } = useDraftEditor({ ...initial, revisionId: initial.workflow?.revisionId ?? null }, (saved) => {
    workflowRef.current = saved.workflow;
    setWorkflow(saved.workflow);
    // An update is not a draft: the drafts list shows drafts only.
    if (!saved.workflow.isUpdate) {
      setDrafts((current) => [summaryOf(saved), ...current.filter((item) => item.id !== saved.id)]);
    }
  });
  const sectionProps = { fields, errors, update };

  // Links in the drafts list never throw away unsaved edits without asking.
  const guard = (href: string) => (event: { preventDefault: () => void }) => {
    if (!dirty) return;
    event.preventDefault();
    void (async () => {
      if (window.confirm("You have unsaved changes.\n\nOK saves them and continues. Cancel lets you discard them instead.")) {
        if (await saveNow()) router.push(href);
      } else if (window.confirm("Discard your unsaved changes and leave this draft?")) {
        router.push(href);
      }
    })();
  };

  return (
    <div className="editor-layout">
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
