/**
 * The part of a free prompt a visitor without an account may read. Pure, and
 * the only place that decides how much that is, so it is unit tested.
 *
 * The cut happens on the server before the page is built: the rest of the text
 * is never sent, so there is nothing to reveal in the browser's inspector. The
 * blurred lines the page draws after it are empty bars, not text.
 */

/** A guest sees at most this share of the prompt... */
export const GUEST_SHARE = 0.5;
/** ...and never more than this many characters, however long the prompt is. */
export const GUEST_MAX_CHARS = 2000;

export type GuestPreview = {
  /** The opening of the prompt: at most half of it. */
  shown: string;
  /** How many bars to draw under it, 2 to 8. A drawing hint, not content. */
  hiddenLines: number;
};

/** Moves the cut before a `{placeholder}` it would split in two. */
function beforeOpenBrace(text: string, cut: number): number {
  const open = text.lastIndexOf("{", cut - 1);
  const close = text.lastIndexOf("}", cut - 1);
  return open > close ? open : cut;
}

export function guestPreview(text: string): GuestPreview {
  const full = text.trim();
  const limit = Math.min(Math.floor(full.length * GUEST_SHARE), GUEST_MAX_CHARS);
  // Prefer the end of a line, then of a word, so the cut reads naturally.
  const window = full.slice(0, limit);
  const line = window.lastIndexOf("\n");
  const word = window.search(/\s\S*$/);
  const boundary = line >= limit / 2 ? line : word > 0 ? word : limit;
  const cut = beforeOpenBrace(full, boundary);
  const shown = full.slice(0, cut).trimEnd();
  const hidden = full.length - shown.length;
  return { shown, hiddenLines: Math.max(2, Math.min(8, Math.ceil(hidden / 70))) };
}
