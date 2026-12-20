/**
 * The curation screen's rules, with no database and no framework: the statuses, the licence list,
 * the dropdown choices, the form schemas, and plain messages for the errors the database
 * functions raise. The database repeats every limit (migration 20261223000000_admin_curation);
 * this gives early, readable answers.
 */
import { z } from "zod";

export const CURATION_STATUSES = ["pending", "accepted", "second_look", "rejected", "published"] as const;
export type CurationStatus = (typeof CURATION_STATUSES)[number];

export const STATUS_LABELS: Record<CurationStatus, string> = {
  pending: "Waiting",
  accepted: "Accepted",
  second_look: "Needs a second glance",
  rejected: "Rejected",
  published: "Published",
};

/** What the three buttons at the bottom of the card do. */
export const DECISIONS = ["accepted", "rejected", "second_look"] as const;
export type Decision = (typeof DECISIONS)[number];

/** Licences that allow commercial reuse with credit. Anything else is refused at import and by the database. */
export const LICENSES = {
  "cc0-1.0": "CC0 1.0 (public domain)",
  mit: "MIT",
  "apache-2.0": "Apache 2.0",
  "bsd-2-clause": "BSD 2-Clause",
  "bsd-3-clause": "BSD 3-Clause",
  "cc-by-4.0": "CC BY 4.0 (credit required)",
} as const;
export type LicenseId = keyof typeof LICENSES;
export const isAllowedLicense = (value: string): value is LicenseId => Object.hasOwn(LICENSES, value);

/** Field limits, the same as the editor's and the database's. */
export const LIMITS = {
  title: 120,
  about: 300,
  body: 20_000,
  example: 8_000,
  longText: 2_000,
  credit: 300,
  note: 500,
  typedTags: 400,
} as const;

/** The same language codes the app's editor offers. Labels come from Intl.DisplayNames. */
export const LANGUAGE_CODES = ["en", "hi", "bn", "ta", "te", "mr", "gu", "kn", "ml", "pa", "ur", "es", "fr", "de", "pt", "ar", "zh", "ja"] as const;

export function languageLabel(code: string): string {
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** "Best with" choices. A prompt can also have none (works anywhere). */
export const BEST_MODELS = ["ChatGPT", "Claude", "Gemini", "Llama", "Mistral", "DeepSeek", "Midjourney", "Stable Diffusion", "DALL·E"] as const;
/** "Works with" tools offered in the dropdown; a reviewer can also type another. */
export const AI_TOOL_CHOICES = ["ChatGPT", "Claude", "Gemini", "Copilot", "Cursor", "Perplexity", "Midjourney", "Stable Diffusion", "Llama", "Mistral", "DeepSeek"] as const;

const id = z.uuid();
const expected = z.iso.datetime();
const text = (max: number) => z.string().max(max);
const list = z.preprocess((value) => (value === undefined ? [] : Array.isArray(value) ? value : [value]), z.array(z.string().max(80)).max(30));

/** Everything the card sends: the edits, the tag choices, and which button was pressed. */
export const cardSchema = z.strictObject({
  itemId: id,
  expected,
  /** `save` keeps the edits and stays on the card; the other three also decide. */
  action: z.enum(["save", ...DECISIONS]),
  title: z.string().trim().min(1).max(LIMITS.title),
  about: text(LIMITS.about).optional().default(""),
  body: z.string().min(1).max(LIMITS.body),
  exampleInput: text(LIMITS.example).optional().default(""),
  exampleOutput: text(LIMITS.example).optional().default(""),
  hubId: z.union([z.literal(""), id]).optional().default(""),
  /** Any code the database accepts, so a prompt imported as Italian or Russian can still be saved; the menu offers the common ones. */
  language: z.string().regex(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/).max(12),
  bestModel: z.union([z.literal(""), z.enum(BEST_MODELS)]).optional().default(""),
  usage: text(LIMITS.longText).optional().default(""),
  requirements: text(LIMITS.longText).optional().default(""),
  limitations: text(LIMITS.longText).optional().default(""),
  credit: text(LIMITS.credit).optional().default(""),
  keepTag: list,
  keepTool: list,
  pickTag: text(40).optional().default(""),
  typedTags: text(LIMITS.typedTags).optional().default(""),
  pickTool: text(40).optional().default(""),
  typedTools: text(LIMITS.typedTags).optional().default(""),
  note: text(LIMITS.note).optional().default(""),
  /** The list the reviewer was in, so the next card comes from the same list and the same source. */
  view: z.enum(["pending", "second_look"]).optional().default("pending"),
  source: text(80).optional().default(""),
});

export const reopenSchema = z.strictObject({ itemId: id, expected });
/** Publishing makes prompts public, so the form must also carry the confirmation. */
export const publishSchema = z.strictObject({ ownerId: z.string().min(1).max(100), confirm: z.literal("yes"), limit: z.coerce.number().int().min(1).max(200).optional().default(50) });

export const CURATION_ERRORS = {
  curation_stale: "Someone else changed or decided this prompt first. It has been reloaded.",
  curation_not_found: "That prompt no longer exists.",
  curation_incomplete: "Choose a hub and write an About text before accepting. A published prompt needs both.",
  curation_hub: "Choose a hub from the list. It may have been switched off.",
  curation_duplicate: "Another collected prompt already has exactly this text. Change the text or reject one of them.",
  curation_note_too_long: `A note can be at most ${LIMITS.note} characters.`,
  curation_not_admin: "Only an admin can publish.",
  curation_owner: "Choose an official account to publish as. Mark one official on the Users page first.",
  curation_decision: "That is not a decision this screen can make.",
  tag_limit: "A prompt can have at most 8 tags and 8 tools. Remove one first.",
  tag_name_length: "A tag name can be at most 40 characters.",
  tag_slug_length: "That tag name turns into an address that is too long. Use a shorter or plainer name.",
} as const;
export type CurationErrorKey = keyof typeof CURATION_ERRORS;

const CODES: [string, CurationErrorKey][] = [
  ["prompy_curation_stale", "curation_stale"],
  ["prompy_curation_not_found", "curation_not_found"],
  ["prompy_curation_incomplete", "curation_incomplete"],
  ["prompy_curation_hub", "curation_hub"],
  // The unique index on the duplicate hash, raised when an edit makes two candidates identical.
  ["curation_item_content_hash_key", "curation_duplicate"],
  ["prompy_curation_note_too_long", "curation_note_too_long"],
  ["prompy_curation_not_admin", "curation_not_admin"],
  ["prompy_curation_owner", "curation_owner"],
  ["prompy_curation_decision", "curation_decision"],
];

/** Maps a database error to a fixed key, or null when it is not a curation error. */
export function curationErrorKey(error: unknown): CurationErrorKey | null {
  const text = error instanceof Error ? error.message : String(error);
  for (const [code, key] of CODES) if (text.includes(code)) return key;
  return null;
}

export const CURATION_NOTICES = {
  saved: "Saved.",
  accepted: "Accepted. It joins the accepted list until an admin publishes it.",
  rejected: "Rejected.",
  second_look: "Marked for a second glance.",
  reopened: "Put back in the queue.",
  published: "Published.",
  published_some: "Published some. The ones that could not be published are listed below with the reason.",
  publish_all_failed: "Nothing was published. Each prompt that failed is listed below with the reason.",
  nothing_to_publish: "There was nothing accepted to publish.",
} as const;
export type CurationNotice = keyof typeof CURATION_NOTICES;

/** The notice shown after each button. */
export const noticeForAction = (action: "save" | Decision): CurationNotice => (action === "save" ? "saved" : action);

/** Where the person goes after pressing a button: the next card (same list and source) after a decision, the same card after Save. */
export function nextAfter(action: "save" | Decision, itemId: string, view: "pending" | "second_look", source = ""): string {
  const query = new URLSearchParams();
  if (action === "save") query.set("item", itemId);
  if (view === "second_look") query.set("view", "second_look");
  if (source) query.set("source", source);
  const text = query.toString();
  return text ? `/curation?${text}` : "/curation";
}
