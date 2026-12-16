import { apiError, HttpError, privateJson, withAuth } from "@/lib/server/api";
import { getPromptDetail } from "@/lib/server/prompt-detail";
import { addToWindow } from "@/lib/server/rate-limit";

/** Same format as the database's prompt_slug_format CHECK. */
const PROMPT_SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const MAX_SLUG_LENGTH = 200;
/** Detail reads per person per minute, counted before the slug is checked. */
const DETAIL_READS_PER_MINUTE = 120;

/**
 * GET /api/prompts/:slug
 * One prompt's details. Paid prompt text is included only for the owner or a
 * buyer with an active entitlement; otherwise each version is `locked: true`
 * with no text. Private, unpublished and unknown prompts are the same 404.
 * Never cached by shared caches (`private, no-store`).
 */
export const GET = withAuth<{ params: Promise<{ slug: string }> }>(async ({ session, context }) => {
  if ((await addToWindow(`prompt-detail:${session.user.id}`, 60)) > DETAIL_READS_PER_MINUTE) {
    throw new HttpError(429, "Too many requests. Wait a minute and try again.");
  }
  const { slug } = await context.params;
  if (slug.length > MAX_SLUG_LENGTH || !PROMPT_SLUG.test(slug)) return apiError(404, "Prompt not found.");
  const detail = await getPromptDetail(slug, session.user.id);
  if (!detail) return apiError(404, "Prompt not found.");
  return privateJson({ prompt: detail });
});
