import { describeMissing } from "@/lib/library/readiness";
import { setVisibility } from "@/lib/server/library";
import { HttpError, privateJson, readJson, withAuth } from "@/lib/server/api";

type Context = { params: Promise<{ id: string }> };

/** The body is one short word, so anything bigger is refused unread. */
const MAX_BODY_BYTES = 256;

/**
 * POST /api/me/prompts/:id/visibility with { "visibility": "public" | "private" }.
 * "public" means ready to publish: still a draft only the owner can see, until
 * review (issue 11) publishes it. Owner only.
 */
export const POST = withAuth<Context>(async ({ request, session, context }) => {
  const { id } = await context.params;
  const body = await readJson(request, MAX_BODY_BYTES);
  const visibility = body && typeof body === "object" ? (body as Record<string, unknown>).visibility : undefined;
  if (visibility !== "public" && visibility !== "private") {
    throw new HttpError(400, 'visibility must be "public" or "private".');
  }
  const result = await setVisibility(session.user.id, id, visibility);
  if (!result.ok) {
    return privateJson(
      { error: `Add ${describeMissing(result.missing)} before marking this ready.`, missing: result.missing },
      422,
    );
  }
  return privateJson({ visibility });
});
