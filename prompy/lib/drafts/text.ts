/** Pure text helpers for drafts. No database, no framework. */

const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/; // matches the database slug CHECKs

export function slugify(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** URL slug for a new prompt: title words plus a short unique suffix. */
export function makePromptSlug(title: string, suffix: string): string {
  const base = slugify(title).slice(0, 60).replace(/-+$/g, "") || "prompt";
  const slug = `${base}-${suffix}`;
  if (!SLUG_PATTERN.test(slug)) throw new Error("Could not build a valid slug.");
  return slug;
}

/** Short stable hash (FNV-1a, 32 bit) as 8 hex digits. Not for security. */
function shortHash(text: string): string {
  let hash = 0x811c9dc5;
  for (const char of text) {
    hash ^= char.codePointAt(0)!;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

/**
 * A tag as shown (trimmed, single spaces) and as stored (slug). Names with no
 * Latin letters or digits (for example Hindi) get a stable `u-<hash>` slug, so
 * the same name always maps to the same tag and is never silently dropped.
 */
export function normaliseTag(raw: string): { name: string; slug: string } | null {
  const name = raw.trim().replace(/\s+/g, " ").replace(/^#+/, "").trim();
  if (!name) return null;
  const slug = slugify(name) || `u-${shortHash(name.normalize("NFC").toLowerCase())}`;
  return { name, slug };
}

/** Whether a tag slug is the hashed form used for names with no Latin letters. */
export const isHashedTagSlug = (slug: string) => /^u-[0-9a-f]{8}$/.test(slug);

/** Whether two tag names are the same tag name (case and spacing ignored). */
export const sameTagName = (a: string, b: string) => {
  const key = (name: string) => name.trim().replace(/\s+/g, " ").normalize("NFC").toLowerCase();
  return key(a) === key(b);
};

/** Normalises a list of tags: removes blanks and duplicates (by slug), keeps order. */
export function normaliseTags(raw: string[]): { name: string; slug: string }[] {
  const seen = new Set<string>();
  const tags: { name: string; slug: string }[] = [];
  for (const item of raw) {
    const tag = normaliseTag(item);
    if (tag && !seen.has(tag.slug)) {
      seen.add(tag.slug);
      tags.push(tag);
    }
  }
  return tags;
}

const PLACEHOLDER = /\{([A-Za-z][A-Za-z0-9_]{0,39})\}/g;

/** {placeholder} names used in a prompt, in order of first use. */
export function detectPlaceholders(body: string): string[] {
  const keys = new Set<string>();
  for (const match of body.matchAll(PLACEHOLDER)) {
    keys.add(match[1]!);
  }
  return [...keys];
}

/**
 * The prompt with each {placeholder} replaced by what was typed for it. A
 * placeholder left blank (or only spaces) stays as {name}, so it is easy to see.
 */
export function fillPlaceholders(body: string, values: Record<string, string>): string {
  // Own keys only: {constructor} or {toString} must not pick up Object.prototype members.
  return body.replace(PLACEHOLDER, (whole, name: string) => {
    const typed = Object.hasOwn(values, name) ? values[name] : undefined;
    return typed?.trim() || whole;
  });
}

export const placeholderLabel = (key: string) => key.replace(/_/g, " ");

/** Whole rupees typed by the user -> paise, or null if it is not a valid price. */
export function rupeesToMinor(input: string, maxRupees: number): number | null {
  const text = input.trim();
  if (!/^\d{1,7}$/.test(text)) return null;
  const rupees = Number(text);
  return rupees >= 1 && rupees <= maxRupees ? rupees * 100 : null;
}

export const minorToRupees = (minor: number | null): string =>
  minor ? String(Math.round(minor / 100)) : "";

/** Text that identical prompts share: case, spacing and line endings ignored. */
export const normaliseForHash = (body: string) =>
  body.replace(/\r\n/g, "\n").trim().replace(/\s+/g, " ").toLowerCase();
