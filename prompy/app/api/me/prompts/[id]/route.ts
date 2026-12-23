import { MAX_REQUEST_BYTES } from "@/lib/drafts/limits";
import { parseDraft } from "@/lib/drafts/validation";
import { getOwnDraft, updateDraft } from "@/lib/server/drafts";
import { deletePrompt } from "@/lib/server/library";
import { recordEvent } from "@/lib/server/analytics/record";
import { privateJson, readJson, withAuth } from "@/lib/server/api";
import { HttpError } from "@/lib/server/http-error";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Context = { params: Promise<{ id: string }> };

/** GET /api/me/prompts/:id: one of the user's own drafts, prompt text included. */
export const GET = withAuth<Context>(async ({ session, context }) => {
  const { id } = await context.params;
  return privateJson({ draft: await getOwnDraft(session.user.id, id) });
});

/**
 * PATCH /api/me/prompts/:id?revision=<id>: save the whole draft form. Owner
 * only. `revision` is the version the editor loaded; if another one is open
 * now (discarded and restarted elsewhere), the save is a 409.
 */
export const PATCH = withAuth<Context>(async ({ request, session, context }) => {
  const { id } = await context.params;
  const revisions = new URL(request.url).searchParams.getAll("revision");
  if (revisions.length > 1 || (revisions[0] !== undefined && !UUID.test(revisions[0]))) {
    throw new HttpError(400, "Invalid version.");
  }
  const parsed = parseDraft(await readJson(request, MAX_REQUEST_BYTES), { allowPreservedMedia: true });
  if (!parsed.ok) return privateJson({ error: "Check the highlighted fields.", errors: parsed.errors }, 400);
  return privateJson({ draft: await updateDraft(session.user.id, id, parsed.values, revisions[0] ?? null) });
});

/** DELETE /api/me/prompts/:id: permanently remove a prompt that was never published or bought. Owner only. */
export const DELETE = withAuth<Context>(async ({ request, session, context }) => {
  const { id } = await context.params;
  await deletePrompt(session.user.id, id);
  recordEvent(request.headers, session.user.id, "library_action", { action: "deleted" });
  return privateJson({ deleted: true });
});
