import { MAX_REQUEST_BYTES } from "@/lib/drafts/limits";
import { parseDraft } from "@/lib/drafts/validation";
import { getOwnDraft, updateDraft } from "@/lib/server/drafts";
import { deletePrompt } from "@/lib/server/library";
import { privateJson, readJson, withAuth } from "@/lib/server/api";

type Context = { params: Promise<{ id: string }> };

/** GET /api/me/prompts/:id: one of the user's own drafts, prompt text included. */
export const GET = withAuth<Context>(async ({ session, context }) => {
  const { id } = await context.params;
  return privateJson({ draft: await getOwnDraft(session.user.id, id) });
});

/** PATCH /api/me/prompts/:id: save the whole draft form. Owner only. */
export const PATCH = withAuth<Context>(async ({ request, session, context }) => {
  const { id } = await context.params;
  const parsed = parseDraft(await readJson(request, MAX_REQUEST_BYTES));
  if (!parsed.ok) return privateJson({ error: "Check the highlighted fields.", errors: parsed.errors }, 400);
  return privateJson({ draft: await updateDraft(session.user.id, id, parsed.values) });
});

/** DELETE /api/me/prompts/:id: permanently remove a prompt that was never published or bought. Owner only. */
export const DELETE = withAuth<Context>(async ({ session, context }) => {
  const { id } = await context.params;
  await deletePrompt(session.user.id, id);
  return privateJson({ deleted: true });
});
