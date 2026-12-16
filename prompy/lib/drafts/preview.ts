/**
 * The public preview of a paid prompt is shown to everyone and indexed for
 * search, so it must be its own short teaser, never a copy of the prompt.
 * The form, the draft API and submission all run this same check.
 */

/** A shared run of this many characters (after normalising) counts as copying. */
export const PREVIEW_COPY_RUN = 60;

export const PREVIEW_COPY_MESSAGE =
  "The public preview repeats the prompt text. Describe what the prompt does instead of quoting it.";

/** Lowercase, with every run of whitespace as one space, so spacing changes do not hide a copy. */
const normalise = (value: string) => value.toLowerCase().replace(/\s+/g, " ").trim();

/**
 * True when the preview and the prompt share PREVIEW_COPY_RUN characters in a
 * row, or when either one contains the whole of a shorter other one. A short
 * common phrase ("You are an expert") is allowed.
 */
export function previewRepeatsPrompt(preview: string, body: string): boolean {
  const p = normalise(preview);
  const b = normalise(body);
  if (!p || !b) return false;
  if (p === b) return true;
  if (b.length < PREVIEW_COPY_RUN) return p.includes(b) && b.length >= PREVIEW_COPY_RUN / 2;
  for (let start = 0; start + PREVIEW_COPY_RUN <= p.length; start += 1) {
    if (b.includes(p.slice(start, start + PREVIEW_COPY_RUN))) return true;
  }
  return false;
}
