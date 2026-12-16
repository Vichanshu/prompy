/**
 * Slug and tag-name rules, copied from the main app (`prompy/lib/drafts/text.ts`)
 * so the admin site makes and checks slugs the same way. A unit test imports the
 * app's own file and compares the two on many inputs, so they cannot drift apart
 * unnoticed. Pure: no database, no framework.
 */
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

/** A tag as shown (trimmed, single spaces) and as stored (slug); names with no Latin letters get a `u-<hash>` slug. */
export function normaliseTag(raw: string): { name: string; slug: string } | null {
  const name = raw.trim().replace(/\s+/g, " ").replace(/^#+/, "").trim();
  if (!name) return null;
  const slug = slugify(name) || `u-${shortHash(name.normalize("NFC").toLowerCase())}`;
  return { name, slug };
}

export type RenameCheck = { ok: true; name: string } | { ok: false; error: "tag_slug_changes" | "tag_name_length" };

/**
 * Whether a tag may take a new display name: it must be a valid name and map to the
 * tag's own slug (capital letters, spacing, accents; for a `u-` slug, letter case only).
 * A rename that gives a different slug would make the editor create a second tag.
 */
export function checkTagRename(currentSlug: string, rawNewName: string): RenameCheck {
  const next = normaliseTag(rawNewName);
  if (!next || next.name.length > 40) return { ok: false, error: "tag_name_length" };
  return next.slug === currentSlug ? { ok: true, name: next.name } : { ok: false, error: "tag_slug_changes" };
}

/** A hub slug from its name, or "" when the name has no Latin letters or digits (then the admin types one). */
export const hubSlugFromName = (name: string): string => slugify(name).slice(0, 60).replace(/-+$/g, "");

export const HUB_SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
