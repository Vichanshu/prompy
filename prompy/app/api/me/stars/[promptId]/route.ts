import { privateJson, withAuth } from "@/lib/server/api";
import { starPrompt, unstarPrompt } from "@/lib/server/stars";

type Context = { params: Promise<{ promptId: string }> };

/** PUT /api/me/stars/<promptId>: star a public prompt (repeating it is harmless). No body. */
export const PUT = withAuth<Context>(async ({ session, context }) => {
  const { promptId } = await context.params;
  return privateJson(await starPrompt(session.user.id, promptId));
});

/** DELETE /api/me/stars/<promptId>: remove your star (repeating it is harmless). No body. */
export const DELETE = withAuth<Context>(async ({ session, context }) => {
  const { promptId } = await context.params;
  return privateJson(await unstarPrompt(session.user.id, promptId));
});
