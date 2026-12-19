import { describeMissing } from "@/lib/library/readiness";
import { recordEvent } from "@/lib/server/analytics/record";
import { submitForReview } from "@/lib/server/publishing";
import { privateJson, withAuth } from "@/lib/server/api";
import { readRevisionId, type PromptRouteContext } from "@/lib/server/workflow-route";

/**
 * POST /api/me/prompts/:id/submit with { "revisionId": "<uuid>" }: sends the
 * open version (a new prompt, a resubmission or an update) for review. Owner
 * only; 422 lists what is still missing.
 */
export const POST = withAuth<PromptRouteContext>(async ({ request, session, context }) => {
  const { id } = await context.params;
  const result = await submitForReview(session.user.id, id, await readRevisionId(request), (sent) =>
    recordEvent(request.headers, session.user.id, "prompt_submitted", sent),
  );
  if (!result.ok) {
    return privateJson(
      { error: `Add ${describeMissing(result.missing)} before submitting.`, missing: result.missing },
      422,
    );
  }
  return privateJson({ submitted: true });
});
