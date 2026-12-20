import type { Metadata } from "next";
import { DraftEditor } from "@/components/create/draft-editor";
import { WorkflowPanel } from "@/components/create/workflow-panel";
import { EmptyState } from "@/components/ui/empty-state";
import { EMPTY_DRAFT, type DraftRecord } from "@/lib/drafts/types";
import { requireSession } from "@/lib/auth/session";
import { getOwnDraft, listEditorOptions, listOwnDrafts } from "@/lib/server/drafts";
import { HttpError } from "@/lib/server/http-error";

/** The draft if it exists and belongs to the user; null otherwise (same answer either way). */
async function loadOwnDraft(userId: string, id: string): Promise<DraftRecord | null> {
  try {
    return await getOwnDraft(userId, id);
  } catch (error) {
    if (error instanceof HttpError && error.status === 404) return null;
    throw error;
  }
}

export const metadata: Metadata = { title: "Create · Prompy" };

export default async function CreatePage({
  searchParams,
}: {
  searchParams: Promise<{ edit?: string | string[] }>;
}) {
  const { edit } = await searchParams;
  const editId = typeof edit === "string" ? edit : undefined;
  const session = await requireSession(editId ? `/create?edit=${encodeURIComponent(editId)}` : "/create");
  const userId = session.user.id;

  const [options, drafts, draft] = await Promise.all([
    listEditorOptions(userId),
    listOwnDrafts(userId),
    editId ? loadOwnDraft(userId, editId) : Promise.resolve(null),
  ]);

  return (
    <main className="site-shell standard-page create-page">
      <div className="page-heading compact">
        <span className="eyebrow">PROMPY CREATOR STUDIO</span>
        <h1>
          {!editId ? "Share what works" : draft?.workflow.isUpdate ? "Update your prompt" : "Edit your draft"}
          <em>.</em>
        </h1>
        <p>
          {draft?.workflow.isUpdate
            ? "Change the listing, text, example or price. The live version stays up until a reviewer approves your update."
            : "Write a prompt, add a saved example and a price if you like, and preview it. Drafts are private and save as you type."}
        </p>
      </div>
      {editId && !draft ? (
        <EmptyState
          title="Draft not found"
          description="This draft may have been removed, or it belongs to another account."
          href="/create"
          action="Start a new draft"
        />
      ) : draft && (draft.workflow.revisionState === "submitted" || draft.workflow.takenDown) ? (
        // In review, or taken down by staff: read-only. Withdraw and discard stay available.
        <div className="editor-locked">
          <WorkflowPanel promptId={draft.id} workflow={draft.workflow} />
        </div>
      ) : (
        <DraftEditor
          // A different draft is a different editor: reset its state.
          key={draft?.id ?? "new"}
          initial={{ id: draft?.id ?? null, fields: draft?.fields ?? EMPTY_DRAFT, workflow: draft?.workflow ?? null }}
          initialDrafts={drafts}
          options={options}
        />
      )}
    </main>
  );
}
