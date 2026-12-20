import { privateJson, withAuth } from "@/lib/server/api";
import { recordEvent } from "@/lib/server/analytics/record";
import { starPrompt, unstarPrompt } from "@/lib/server/stars";

type Context = { params: Promise<{ promptId: string }> };

/** PUT /api/me/stars/<promptId>: star a public prompt (repeating it is harmless). No body. */
export const PUT = withAuth<Context>(async ({ request, session, context }) => {
  const { promptId } = await context.params;
  const added = () => recordEvent(request.headers, session.user.id, "star_changed", { promptId, change: "added" });
  return privateJson(await starPrompt(session.user.id, promptId, added));
});

/** DELETE /api/me/stars/<promptId>: remove your star (repeating it is harmless). No body. */
export const DELETE = withAuth<Context>(async ({ request, session, context }) => {
  const { promptId } = await context.params;
  const removed = () => recordEvent(request.headers, session.user.id, "star_changed", { promptId, change: "removed" });
  return privateJson(await unstarPrompt(session.user.id, promptId, removed));
});
