/**
 * Hub and tag forms, the fixed picture list, and plain messages for the errors the
 * database raises (constraint names from migration 20261213020000_taxonomy_rules and
 * the foreign keys). Pure, so it is tested without a database. The database repeats
 * every rule; this only gives early, readable answers.
 */
import { z } from "zod";

import { HUB_SLUG } from "./slug";

/** The artwork files the main app ships in `public/images`. Adding one means adding it there first. */
export const HUB_IMAGES = [
  "hub-students.webp", "hub-accounting.webp", "hub-work.webp", "hub-writing.webp",
  "hub-careers.webp", "hub-business.webp", "hub-coding.webp", "hub-everyday.webp",
  "categories.webp", "observatory.webp", "resource-plates.webp", "creator-portraits.webp",
] as const;

const id = z.uuid();
const expectedTime = z.iso.datetime();
const hubFields = {
  name: z.string().trim().min(1).max(60),
  description: z.string().trim().max(300).optional().default(""),
  imageKey: z.union([z.literal(""), z.enum(HUB_IMAGES)]).optional().default(""),
  sortOrder: z.coerce.number().int().min(0).max(9999),
  active: z.enum(["true", "false"]),
};

/** `slug` is only read when creating; an empty one is made from the name. */
export const hubCreateSchema = z.strictObject({ ...hubFields, slug: z.string().trim().max(60).optional().default("") });
export const hubUpdateSchema = z.strictObject({ ...hubFields, id, expected: expectedTime });
export const hubDeleteSchema = z.strictObject({ id, expected: expectedTime, confirm: z.literal("yes") });
/** Accept or decline a member's request for a new hub. A note is needed to decline. */
export const hubRequestResolveSchema = z
  .strictObject({
    id,
    expected: expectedTime,
    decision: z.enum(["accepted", "declined"]),
    note: z.string().trim().max(500).optional().default(""),
  })
  .refine((value) => value.decision === "accepted" || value.note !== "", { path: ["note"], message: "A note is needed to decline." });

export const tagRenameSchema = z.strictObject({ id, name: z.string().trim().min(1).max(60), expected: z.string().min(1).max(60) });
export const tagDeleteSchema = z.strictObject({ id, expected: z.string().min(1).max(60), confirm: z.literal("yes") });

/** The slug for a new hub: what was typed, else made from the name. */
export function resolveHubSlug(typed: string, madeFromName: string): { slug: string } | { error: "hub_slug_bad" } {
  const slug = typed.trim() || madeFromName;
  return slug && slug.length <= 60 && HUB_SLUG.test(slug) ? { slug } : { error: "hub_slug_bad" };
}

export const TAXONOMY_ERRORS = {
  taxonomy_changed: "Someone else changed this since you opened it. The page has been reloaded, so check it and try again.",
  taxonomy_not_found: "That no longer exists.",
  hub_name_length: "A hub name is 1 to 60 characters, with no spaces at the start or end.",
  hub_name_taken: "Another hub already has that name (capital letters are ignored).",
  hub_slug_taken: "Another hub already uses that web address.",
  hub_slug_bad: "Type a web address with lowercase letters, digits and single hyphens (up to 60 characters). A name with no Latin letters needs one typed by hand.",
  hub_description_length: "A description is at most 300 characters.",
  hub_sort_order_range: "Sort order is a whole number from 0 to 9999.",
  hub_image_bad: "Choose one of the listed pictures.",
  hub_in_use: "Prompts use this hub, so it cannot be deleted. Hide it instead.",
  tag_name_length: "A tag name is 1 to 40 characters, with no spaces at the start or end.",
  tag_slug_changes: "That change would give the tag a different web address, which would split it into two tags. Only capital letters, spacing and accents can change.",
  tag_in_use: "Prompts use this tag, so it cannot be deleted.",
  slug_fixed: "A web address can never be changed.",
  hub_request_changed: "That request was already decided or changed. The list has been reloaded.",
  hub_request_note_needed: "Write a short note for the member to decline a request (up to 500 characters).",
} as const;
export type TaxonomyErrorKey = keyof typeof TAXONOMY_ERRORS;

/** Constraint, index and function names (as they appear in the database message) to keys. */
const CODES: [string, TaxonomyErrorKey][] = [
  ["prompy_taxonomy_changed", "taxonomy_changed"],
  ["hub_name_lower_key", "hub_name_taken"],
  ["hub_slug_key", "hub_slug_taken"],
  ["hub_name_length", "hub_name_length"],
  ["hub_description_length", "hub_description_length"],
  ["hub_sort_order_range", "hub_sort_order_range"],
  ["hub_slug_length", "hub_slug_bad"],
  ["hub_slug_format", "hub_slug_bad"],
  ["hub_image_key_format", "hub_image_bad"],
  ["prompt_revision_hub_id_fkey", "hub_in_use"],
  ["tag_name_length", "tag_name_length"],
  ["revision_tag_tag_id_fkey", "tag_in_use"],
  ["cannot change", "slug_fixed"],
  ["prompy_hub_request_stale", "hub_request_changed"],
  ["prompy_hub_request_not_found", "hub_request_changed"],
  ["prompy_hub_request_note_required", "hub_request_note_needed"],
  ["prompy_hub_request_note_too_long", "hub_request_note_needed"],
];

/** Maps a database error to a fixed key, or null when it is not one of these. `prompy_admin_not_found` is shared with other pages. */
export function taxonomyErrorKey(error: unknown): TaxonomyErrorKey | null {
  const text = error instanceof Error ? error.message : String(error);
  for (const [code, key] of CODES) if (text.includes(code)) return key;
  return null;
}

export const TAXONOMY_NOTICES = {
  hub_created: "Hub added. It shows in the app on the next page load.",
  hub_updated: "Hub saved. It shows in the app on the next page load.",
  hub_deleted: "Hub deleted.",
  tag_renamed: "Tag renamed. It shows in the app on the next page load.",
  tag_deleted: "Tag deleted.",
  hub_request_accepted: "Request marked as accepted. Add the hub below if you have not yet.",
  hub_request_declined: "Request declined. The member sees your note.",
} as const;

export const TAG_KINDS = ["topic", "task", "output_type", "ai_tool"] as const;
export const TAG_PAGE_SEARCH_MAX = 80;

export type TagFilters = { q: string | null; kind: string | null; unused: boolean; after: { name: string; id: string } | null };

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/** Reads the tag list's query string; anything unexpected is ignored, never an error. */
export function parseTagFilters(params: Record<string, string | string[] | undefined>): TagFilters {
  const q = first(params.q)?.trim().slice(0, TAG_PAGE_SEARCH_MAX) ?? "";
  const kind = first(params.kind);
  const afterName = first(params.afterName);
  const afterId = first(params.afterId);
  return {
    q: q.length >= 2 ? q : null,
    kind: kind && (TAG_KINDS as readonly string[]).includes(kind) ? kind : null,
    unused: first(params.unused) === "yes",
    after: afterName && afterId && /^[0-9a-f-]{36}$/i.test(afterId) && afterName.length <= 60 ? { name: afterName, id: afterId } : null,
  };
}

/** The query string for a tag list page, with an optional "next page" position. */
export function tagQuery(filters: Omit<TagFilters, "after">, after?: { name: string; id: string } | null): string {
  const query = new URLSearchParams();
  if (filters.q) query.set("q", filters.q);
  if (filters.kind) query.set("kind", filters.kind);
  if (filters.unused) query.set("unused", "yes");
  if (after) {
    query.set("afterName", after.name);
    query.set("afterId", after.id);
  }
  const text = query.toString();
  return text ? `?${text}` : "";
}
