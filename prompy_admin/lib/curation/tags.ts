/**
 * Tag names and slugs for curated prompts. The same rules the main app's editor uses
 * (`prompy/lib/drafts/text.ts`), copied because the admin website is a separate package; a unit
 * test imports both and checks they give the same answers, so the two cannot drift apart.
 * Pure: no database, no framework.
 */

export type CuratedTag = { name: string; slug: string };

/** At most this many topic tags and this many "works with" tools on one prompt (the editor's limits). */
export const MAX_TAGS = 8;
export const TAG_NAME_MAX = 40;
/** The database's limit on a tag's address; a name can normalise to a longer one (for example ligatures expand). */
export const TAG_SLUG_MAX = 80;

export function slugify(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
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
 * A tag as shown (trimmed, single spaces) and as stored (slug). Names with no Latin letters or
 * digits get a stable `u-<hash>` slug, so the same name always maps to the same tag.
 */
export function normaliseTag(raw: string): CuratedTag | null {
  const name = raw.trim().replace(/\s+/g, " ").replace(/^#+/, "").trim();
  if (!name) return null;
  const slug = slugify(name) || `u-${shortHash(name.normalize("NFC").toLowerCase())}`;
  return { name, slug };
}

/** Removes blanks and duplicates (by slug) and keeps the order. */
export function normaliseTags(raw: string[]): CuratedTag[] {
  const seen = new Set<string>();
  const tags: CuratedTag[] = [];
  for (const item of raw) {
    const tag = normaliseTag(item);
    if (tag && !seen.has(tag.slug)) {
      seen.add(tag.slug);
      tags.push(tag);
    }
  }
  return tags;
}

/** Splits what a reviewer typed ("a, b; c" or one per line) into separate names. */
export const splitTagInput = (text: string): string[] => text.split(/[,;\n]+/).map((part) => part.trim()).filter(Boolean);

/**
 * The tags after a reviewer's edit: the ones they kept (by slug), then the one chosen from the
 * list, then any typed. Order is kept and duplicates dropped. Returns an error when over the limit
 * or a name is too long, so the page can say so instead of silently dropping a tag.
 */
export function buildTags(input: { all: CuratedTag[]; keepSlugs: string[]; picked: string; typed: string }): { tags: CuratedTag[] } | { error: "tag_limit" | "tag_name_length" | "tag_slug_length" } {
  const kept = input.all.filter((tag) => input.keepSlugs.includes(tag.slug)).map((tag) => tag.name);
  const added = [...(input.picked ? [input.picked] : []), ...splitTagInput(input.typed)];
  const tags = normaliseTags([...kept, ...added]);
  if (tags.some((tag) => [...tag.name].length > TAG_NAME_MAX)) return { error: "tag_name_length" };
  if (tags.some((tag) => tag.slug.length > TAG_SLUG_MAX)) return { error: "tag_slug_length" };
  if (tags.length > MAX_TAGS) return { error: "tag_limit" };
  return { tags };
}

/** Reads the stored JSON back into tags, ignoring anything malformed. */
export function readTags(value: unknown): CuratedTag[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    const name = (entry as { name?: unknown } | null)?.name;
    const slug = (entry as { slug?: unknown } | null)?.slug;
    return typeof name === "string" && typeof slug === "string" ? [{ name, slug }] : [];
  });
}
