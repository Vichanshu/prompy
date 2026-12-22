/**
 * The part of a free prompt a visitor without an account may read. Pure, and
 * the only place that decides how much that is, so it is unit tested.
 *
 * The cut happens on the server before the page is built: the rest of the text
 * is never sent, so there is nothing to reveal in the browser's inspector. The
 * blurred text the page draws after it is made-up filler, not the prompt.
 */

/** A guest sees at most this share of the prompt... */
export const GUEST_SHARE = 0.5;
/** ...and never more than this many characters, however long the prompt is. */
export const GUEST_MAX_CHARS = 2000;

export type GuestPreview = {
  /** The opening of the prompt: at most half of it. */
  shown: string;
  /** About how many characters were left out, rounded and capped: how much blur to draw. Not content. */
  hiddenChars: number;
};

/** The blur never needs more than this many characters of filler. */
export const MAX_BLUR_CHARS = 700;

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
  return { shown, hiddenChars: Math.min(MAX_BLUR_CHARS, Math.max(120, Math.round(hidden / 20) * 20)) };
}

/**
 * Filler that flows like prompt text once it is blurred: words of mixed length
 * made of one block character, so it is not readable, searchable or the prompt.
 * Fixed pattern, never derived from the hidden text.
 */
export function blurFiller(chars: number): string {
  const lengths = [5, 3, 7, 4, 2, 6, 8, 3, 5, 4, 9, 2, 6, 3, 7];
  const words: string[] = [];
  let used = 0;
  for (let i = 0; used < chars; i += 1) {
    const length = lengths[i % lengths.length]!;
    words.push("▒".repeat(length));
    used += length + 1;
  }
  return words.join(" ");
}
