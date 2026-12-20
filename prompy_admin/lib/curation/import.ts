/**
 * Turns a file of prompts from an open-licence source into candidates for the curation screen.
 * Pure: no database, no network. The import script (scripts/curation-import.ts) reads the file,
 * calls this, and inserts what comes out. Anything this refuses is counted with its reason, never
 * dropped silently.
 */
import { isAllowedLicense, LICENSES, LIMITS } from "./rules";
import { MAX_TAGS, normaliseTags, splitTagInput, TAG_NAME_MAX, TAG_SLUG_MAX, type CuratedTag } from "./tags";

export type FieldMap = {
  title?: string;
  body: string;
  input?: string;
  output?: string;
  about?: string;
  id?: string;
  credit?: string;
  tags?: string;
  language?: string;
};

export type Candidate = {
  externalId: string | null;
  title: string;
  about: string;
  body: string;
  exampleInput: string | null;
  exampleOutput: string | null;
  credit: string | null;
  tags: CuratedTag[];
  language: string;
};

export type Skipped = { row: number; reason: SkipReason };
export type SkipReason = "no_text" | "too_short" | "too_long" | "mostly_symbols" | "repeated_in_file";
export const SKIP_LABELS: Record<SkipReason, string> = {
  no_text: "no prompt text",
  too_short: "too short to be useful",
  too_long: "longer than a prompt can be",
  mostly_symbols: "mostly symbols, not words",
  repeated_in_file: "the same text appears earlier in the file",
};

/** Shortest text that can be a useful prompt. Anything shorter is a fragment, not a prompt. */
export const MIN_BODY_CHARS = 40;

/** Reads CSV (quoted fields, doubled quotes, line breaks inside quotes) into rows of text. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const input = text.replace(/^﻿/, "");
  for (let i = 0; i < input.length; i += 1) {
    const char = input[i]!;
    if (quoted) {
      if (char === '"' && input[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && input[i + 1] === "\n") i += 1;
      row.push(field);
      field = "";
      if (row.some((cell) => cell !== "")) rows.push(row);
      row = [];
    } else field += char;
  }
  row.push(field);
  if (row.some((cell) => cell !== "")) rows.push(row);
  return rows;
}

export type RawRecord = Record<string, string>;

/** CSV with a header row, or JSON (an array of objects, or an object with an `items` / `prompts` / `data` array). */
export function readRecords(text: string, format: "csv" | "json"): RawRecord[] {
  if (format === "csv") {
    const [header, ...rest] = parseCsv(text);
    if (!header) return [];
    const names = header.map((name) => name.trim());
    return rest.map((cells) => Object.fromEntries(names.map((name, index) => [name, cells[index] ?? ""])));
  }
  const parsed: unknown = JSON.parse(text);
  const list = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === "object"
      ? ((parsed as Record<string, unknown>).items ?? (parsed as Record<string, unknown>).prompts ?? (parsed as Record<string, unknown>).data)
      : null;
  if (!Array.isArray(list)) throw new Error("The JSON file must be an array of prompts, or an object with an items, prompts or data array.");
  return list.map((entry) =>
    Object.fromEntries(
      Object.entries((entry && typeof entry === "object" ? entry : {}) as Record<string, unknown>).map(([key, value]) => [
        key,
        typeof value === "string" ? value : value === null || value === undefined ? "" : Array.isArray(value) ? value.join(", ") : String(value),
      ]),
    ),
  );
}

const clean = (value: string | undefined) => (value ?? "").replace(/\r\n/g, "\n").trim();

/** A title from the first line of the prompt, when the source has none. */
export function titleFromBody(body: string): string {
  const first = body.split("\n").find((line) => line.trim() !== "") ?? "";
  const words = first.replace(/^[#>*\-\s]+/, "").replace(/\s+/g, " ").trim();
  const cut = words.length > 80 ? `${words.slice(0, 77).trimEnd()}…` : words;
  return cut || "Untitled prompt";
}

const letters = (text: string) => (text.match(/\p{L}/gu) ?? []).length;
const sameText = (body: string) => body.replace(/\s+/g, " ").trim().toLowerCase();

export function toCandidates(records: RawRecord[], map: FieldMap): { candidates: Candidate[]; skipped: Skipped[] } {
  const candidates: Candidate[] = [];
  const skipped: Skipped[] = [];
  const seen = new Set<string>();
  records.forEach((record, index) => {
    const row = index + 1;
    const body = clean(record[map.body]);
    if (!body) return void skipped.push({ row, reason: "no_text" });
    if (body.length < MIN_BODY_CHARS) return void skipped.push({ row, reason: "too_short" });
    if (body.length > LIMITS.body) return void skipped.push({ row, reason: "too_long" });
    if (letters(body) < body.length * 0.4) return void skipped.push({ row, reason: "mostly_symbols" });
    const key = sameText(body);
    if (seen.has(key)) return void skipped.push({ row, reason: "repeated_in_file" });
    seen.add(key);

    const given = clean(map.title ? record[map.title] : "");
    const title = (given || titleFromBody(body)).slice(0, LIMITS.title).trim();
    const input = clean(map.input ? record[map.input] : "");
    const output = clean(map.output ? record[map.output] : "");
    const language = clean(map.language ? record[map.language] : "").toLowerCase();
    candidates.push({
      externalId: clean(map.id ? record[map.id] : "") || null,
      title,
      about: clean(map.about ? record[map.about] : "").slice(0, LIMITS.about),
      body,
      exampleInput: input ? input.slice(0, LIMITS.example) : null,
      exampleOutput: output ? output.slice(0, LIMITS.example) : null,
      credit: clean(map.credit ? record[map.credit] : "").slice(0, LIMITS.credit) || null,
      tags: normaliseTags(splitTagInput(clean(map.tags ? record[map.tags] : ""))).filter((tag) => [...tag.name].length <= TAG_NAME_MAX && tag.slug.length <= TAG_SLUG_MAX).slice(0, MAX_TAGS),
      language: /^[a-z]{2,3}$/.test(language) ? language : "en",
    });
  });
  return { candidates, skipped };
}

/** The checks on the source itself, before any row is read. Returns a message for the first problem, or null. */
export function checkSource(input: { name: string; license: string; url?: string }): string | null {
  if (!input.name.trim() || input.name.length > 80) return "The source name is required and can be at most 80 characters.";
  if (!isAllowedLicense(input.license)) {
    return `The licence "${input.license}" is not allowed. Allowed: ${Object.keys(LICENSES).join(", ")}. Prompts under non-commercial, no-derivatives, share-alike, unknown or missing licences are not imported.`;
  }
  if (input.url && !/^https:\/\/[^\s/?#]+/.test(input.url)) return "The source URL must start with https://.";
  return null;
}

export function summarise(total: number, candidates: number, skipped: Skipped[]): string[] {
  const counts = new Map<SkipReason, number>();
  for (const item of skipped) counts.set(item.reason, (counts.get(item.reason) ?? 0) + 1);
  return [
    `${total} rows read, ${candidates} usable.`,
    ...[...counts.entries()].map(([reason, count]) => `  skipped ${count}: ${SKIP_LABELS[reason]}`),
  ];
}
