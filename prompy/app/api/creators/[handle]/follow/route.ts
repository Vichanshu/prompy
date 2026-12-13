import { privateJson, withAuth } from "@/lib/server/api";
import { follow, unfollow } from "@/lib/server/follows";

type Context = { params: Promise<{ handle: string }> };

/** PUT /api/creators/<handle>/follow: follow (repeating it is harmless). */
export const PUT = withAuth<Context>(async ({ session, context }) => {
  const { handle } = await context.params;
  return privateJson(await follow(session.user, handle));
});

/** DELETE /api/creators/<handle>/follow: unfollow (repeating it is harmless). */
export const DELETE = withAuth<Context>(async ({ session, context }) => {
  const { handle } = await context.params;
  return privateJson(await unfollow(session.user, handle));
});
