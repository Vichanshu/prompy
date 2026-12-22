import { MAX_REQUEST_BYTES } from "@/lib/drafts/limits";
import { parseDraft } from "@/lib/drafts/validation";
import { createDraft, listOwnDrafts } from "@/lib/server/drafts";
import { recordEvent } from "@/lib/server/analytics/record";
import { privateJson, readJson, withAuth } from "@/lib/server/api";
import { getSettings } from "@/lib/server/settings";

/** GET /api/me/prompts: the signed-in user's drafts (titles only, never prompt text). */
export const GET = withAuth(async ({ session }) =>
  privateJson({ drafts: await listOwnDrafts(session.user.id) }),
);

/** POST /api/me/prompts: start a private draft owned by the signed-in user. */
export const POST = withAuth(async ({ request, session }) => {
  const parsed = parseDraft(await readJson(request, MAX_REQUEST_BYTES));
  if (!parsed.ok) return privateJson({ error: "Check the highlighted fields.", errors: parsed.errors }, 400);
  const draft = await createDraft(session.user.id, parsed.values);
  recordEvent(request.headers, session.user.id, "library_action", { action: "created" });
  return privateJson({ draft, limit: (await getSettings()).drafts_per_account }, 201);
});
