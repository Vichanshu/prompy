import { apiError, privateJson, withAuth } from "@/lib/server/api";
import { getPromptDetail } from "@/lib/server/prompt-detail";

/**
 * GET /api/prompts/:slug
 * One prompt's details. Paid prompt text is included only for the owner or a
 * buyer with an active entitlement; otherwise each version is `locked: true`
 * with no text. Private and unpublished prompts are 404 for everyone but the owner.
 */
export const GET = withAuth<{ params: Promise<{ slug: string }> }>(async ({ session, context }) => {
  const { slug } = await context.params;
  const detail = await getPromptDetail(slug, session.user.id);
  if (!detail) return apiError(404, "Prompt not found.");
  return privateJson({ prompt: detail });
});
