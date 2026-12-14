/**
 * Shared by the star API and the star button. Pure, so it is unit tested.
 */

/** Star changes (star or unstar) one person may make per minute. */
export const STAR_CHANGES_PER_MINUTE = 60;

export const STAR_MESSAGES = {
  notFound: "Prompt not found.",
  rateLimited: "You're starring very quickly. Wait a minute, then try again.",
  failed: "Could not update your star. Try again.",
  offline: "Could not update your star. Check your connection.",
} as const;

/** What PUT and DELETE /api/me/stars/:promptId answer. Count is null when the prompt is not publicly listed. */
export type StarState = { starred: boolean; starCount: number | null };

/** What the button shows. */
export type StarView = { starred: boolean; count: number };

/** The button's guess while the request is out: flip, and move the count by one. */
export function optimisticStar(view: StarView): StarView {
  const starred = !view.starred;
  return { starred, count: Math.max(0, view.count + (starred ? 1 : -1)) };
}

/** The server's answer, or null if the body is not a star state. */
export function parseStarState(body: unknown): StarState | null {
  if (!body || typeof body !== "object") return null;
  const { starred, starCount } = body as Record<string, unknown>;
  if (typeof starred !== "boolean") return null;
  if (starCount !== null && !(typeof starCount === "number" && Number.isInteger(starCount) && starCount >= 0)) {
    return null;
  }
  return { starred, starCount };
}

/**
 * Where the button ends after a successful answer. A null count (the prompt
 * stopped being listed) keeps the last count shown rather than inventing one.
 */
export function settledStar(previous: StarView, state: StarState): StarView {
  return { starred: state.starred, count: state.starCount ?? previous.count };
}

/** The message for a failed request: the server's own wording when it sent one. */
export function starErrorMessage(status: number, body: unknown): string {
  if (status === 429) return STAR_MESSAGES.rateLimited;
  if (body && typeof body === "object" && "error" in body) {
    const message = (body as { error: unknown }).error;
    if (typeof message === "string" && message.trim()) return message.slice(0, 200);
  }
  return STAR_MESSAGES.failed;
}

/** "12 stars", "1 star". */
export const starCountLabel = (count: number) => `${count.toLocaleString("en-IN")} ${count === 1 ? "star" : "stars"}`;
