import type { Access } from "@/lib/domain";
import { LIMITS } from "./limits";
import { PREVIEW_COPY_MESSAGE, previewRepeatsPrompt } from "./preview";
import { normaliseTags, rupeesToMinor } from "./text";
import { EMPTY_DRAFT, type DraftFields } from "./types";
import { isOutputKind, safeHttpsUrl } from "@/lib/prompt-detail/output";

/** A checked draft, ready to store. Tags are normalised; price is in paise. */
export type DraftValues = Omit<DraftFields, "tags" | "aiTools" | "price" | "hub" | "exampleId" | "exampleImageUrl" | "exampleUrl" | "exampleKind"> & {
  // An older editor may omit these fields. Omission preserves saved media;
  // an explicit empty string clears it.
  exampleId?: string;
  exampleImageUrl?: string;
  exampleUrl?: string;
  exampleKind?: DraftFields["exampleKind"];
  hubSlug: string | null;
  tags: { name: string; slug: string }[];
  aiTools: { name: string; slug: string }[];
  priceMinor: number | null;
};

export type FieldErrors = Partial<Record<keyof DraftFields, string>>;

export type ParseResult =
  | { ok: true; values: DraftValues }
  | { ok: false; errors: FieldErrors };

const LANGUAGE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
const HUB_SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

const text = (value: unknown) => (typeof value === "string" ? value.replace(/\r\n/g, "\n") : "");
const list = (value: unknown) =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];

/**
 * Checks an untrusted draft (a JSON body or form state). The server always
 * runs this; the form runs it too so people see the same messages before saving.
 * A draft needs only a title: the rest can be filled in later.
 */
export function parseDraft(input: unknown, options: { allowPreservedMedia?: boolean } = {}): ParseResult {
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const errors: FieldErrors = {};
  const tooLong = (key: keyof DraftFields, value: string, max: number, label: string) => {
    if (value.length > max) errors[key] = `${label} can be at most ${max.toLocaleString("en-IN")} characters.`;
  };

  const title = text(raw.title).trim();
  if (!title) errors.title = "Add a title to save this draft.";
  tooLong("title", title, LIMITS.title, "The title");

  const summary = text(raw.summary).trim();
  tooLong("summary", summary, LIMITS.summary, "The description");

  const body = text(raw.body).trim();
  tooLong("body", body, LIMITS.body, "The prompt");

  const usageInstructions = text(raw.usageInstructions).trim();
  const requirements = text(raw.requirements).trim();
  const limitations = text(raw.limitations).trim();
  tooLong("usageInstructions", usageInstructions, LIMITS.longText, "Usage instructions");
  tooLong("requirements", requirements, LIMITS.longText, "Requirements");
  tooLong("limitations", limitations, LIMITS.longText, "Limitations");

  const attribution = text(raw.attribution).trim();
  tooLong("attribution", attribution, LIMITS.attribution, "The source");

  const preview = text(raw.preview).trim();
  tooLong("preview", preview, LIMITS.preview, "The public preview");

  const exampleId = raw.exampleId === undefined ? undefined : text(raw.exampleId).trim().toLowerCase();
  if (raw.exampleId !== undefined && (typeof raw.exampleId !== "string" || (exampleId && !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(exampleId)))) {
    errors.exampleId = "Reload this draft to select its example.";
  }
  const exampleInput = text(raw.exampleInput).trim();
  const exampleOutput = text(raw.exampleOutput).trim();
  const exampleModel = text(raw.exampleModel).trim();
  tooLong("exampleInput", exampleInput, LIMITS.example, "The sample input");
  tooLong("exampleOutput", exampleOutput, LIMITS.example, "The example output");
  tooLong("exampleModel", exampleModel, LIMITS.exampleModel, "The tool name");

  const outputUrl = (key: "exampleImageUrl" | "exampleUrl") => {
    if (raw[key] === undefined) return undefined;
    if (typeof raw[key] !== "string") {
      errors[key] = "Enter a full https:// URL without a username or password.";
      return "";
    }
    const value = raw[key].trim();
    if (!value) return "";
    const url = safeHttpsUrl(value);
    if (value.length > LIMITS.exampleUrl || (url && url.length > LIMITS.exampleUrl)) {
      errors[key] = `The URL can be at most ${LIMITS.exampleUrl} characters.`;
    } else if (!url || /[\s\u0000-\u001f\u007f]/u.test(value)) {
      errors[key] = "Enter a full https:// URL without a username or password.";
    }
    return url ?? "";
  };
  const exampleImageUrl = outputUrl("exampleImageUrl");
  const exampleUrl = outputUrl("exampleUrl");
  let exampleKind: DraftFields["exampleKind"] | undefined;
  if (raw.exampleKind !== undefined) {
    const kind = text(raw.exampleKind).trim();
    if (typeof raw.exampleKind === "string" && (kind === "" || isOutputKind(kind))) {
      exampleKind = kind;
    } else {
      errors.exampleKind = "Choose an output format from the list.";
    }
  }

  const mayKeepMedia = options.allowPreservedMedia && (exampleImageUrl === undefined || exampleUrl === undefined);
  if (!mayKeepMedia && !exampleOutput && !exampleImageUrl && !exampleUrl && (exampleInput || exampleModel || exampleKind)) {
    errors.exampleOutput = "Add the example output this input and tool produced.";
  }

  const hub = text(raw.hub).trim();
  if (hub && !HUB_SLUG.test(hub)) errors.hub = "Choose a hub from the list.";

  const language = text(raw.language).trim() || EMPTY_DRAFT.language;
  if (language.length > LIMITS.languageCode || !LANGUAGE.test(language)) {
    errors.language = "Choose a language from the list.";
  }

  const tags = normaliseTags(list(raw.tags));
  if (tags.some((tag) => tag.name.length > LIMITS.tagLength)) {
    errors.tags = `Each tag can be at most ${LIMITS.tagLength} characters.`;
  } else if (tags.length > LIMITS.tags) {
    errors.tags = `Use at most ${LIMITS.tags} tags.`;
  }
  const aiTools = normaliseTags(list(raw.aiTools));
  if (aiTools.some((tool) => tool.name.length > LIMITS.tagLength)) {
    errors.aiTools = `Each tool name can be at most ${LIMITS.tagLength} characters.`;
  } else if (aiTools.length > LIMITS.aiTools) {
    errors.aiTools = `Pick at most ${LIMITS.aiTools} AI tools.`;
  }

  const duplicate = tags.find((tag) => aiTools.some((tool) => tool.slug === tag.slug));
  if (duplicate) {
    errors.aiTools = `"${duplicate.name}" is in both Tags and Works with. Keep it in one.`;
  }

  const access: Access = raw.access === "paid" ? "paid" : "free";
  let priceMinor: number | null = null;
  if (access === "paid") {
    const typed = typeof raw.price === "string" || typeof raw.price === "number" ? String(raw.price) : "";
    priceMinor = rupeesToMinor(typed, LIMITS.priceRupeesMax);
    if (priceMinor === null) {
      errors.price = `Enter a whole-rupee price from 1 to ${LIMITS.priceRupeesMax.toLocaleString("en-IN")}.`;
    }
  }

  // Only a paid prompt shows its preview. Skip the scan for a body already over its limit.
  if (access === "paid" && !errors.body && !errors.preview && previewRepeatsPrompt(preview, body)) {
    errors.preview = PREVIEW_COPY_MESSAGE;
  }

  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    values: {
      title, summary, body, usageInstructions, requirements, limitations, attribution, preview,
      exampleInput, exampleOutput, exampleModel, language, access, priceMinor,
      exampleId, exampleImageUrl, exampleUrl, exampleKind,
      hubSlug: hub || null, tags, aiTools,
    },
  };
}
