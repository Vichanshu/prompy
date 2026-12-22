/**
 * How an example's output is presented on the review page. Mirrors the member
 * app's prompy/lib/prompt-detail/output.ts (a separate package, so a copy):
 * the creator's chosen kind wins, otherwise the kind is worked out the same
 * way the public page does it, so the reviewer sees the same layout.
 */

export const OUTPUT_KINDS = ["text", "code", "image", "website"] as const;
export type OutputKind = (typeof OUTPUT_KINDS)[number];

/** Hubs whose linked outputs are websites or apps (same list as the member app). */
const WEBSITE_HUBS = new Set(["coding"]);

/** An absolute https URL without credentials, normalised, or null: never javascript:, data:, http: or a relative path. */
export function safeHttpsUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" || !url.hostname || url.username || url.password) return null;
    return url.href;
  } catch {
    return null;
  }
}

export function isOutputKind(value: unknown): value is OutputKind {
  return typeof value === "string" && (OUTPUT_KINDS as readonly string[]).includes(value);
}

/** Output wrapped in a Markdown code fence, or that reads like source code. */
export function looksLikeCode(output: string): boolean {
  const text = output.trim();
  if (/^```/.test(text)) return true;
  return /^(<!doctype html|<html|import |export |const |function |def |class |#include)/i.test(text);
}

/**
 * Strips one surrounding Markdown code fence, if there is one. The closing fence is at least as long
 * as the opening one, so ````js ... ```` is stripped whole. Written without a backtracking regular
 * expression: a creator can save text built to make one stall the server.
 */
export function stripCodeFence(output: string): string {
  const text = output.trim();
  const opening = /^`{3,}/.exec(text);
  const firstLine = text.indexOf("\n");
  if (!opening || firstLine < 0) return output;
  let end = text.length;
  while (end > firstLine + 1 && text.charCodeAt(end - 1) === 96) end--;
  if (text.length - end < opening[0].length) return output;
  const body = text.slice(firstLine + 1, end);
  return body.endsWith("\n") ? body.slice(0, -1) : body;
}

/** The kind users see, and whether the creator chose it or it was worked out. */
export function resolveOutputKind(input: {
  kind: string | null;
  hubSlug: string | null;
  output: string;
  visitUrl: string | null;
  imageUrl: string | null;
}): { kind: OutputKind; chosen: boolean } {
  if (isOutputKind(input.kind)) return { kind: input.kind, chosen: true };
  if (input.visitUrl && input.hubSlug && WEBSITE_HUBS.has(input.hubSlug)) return { kind: "website", chosen: false };
  if (input.imageUrl && !input.output.trim()) return { kind: "image", chosen: false };
  if (looksLikeCode(input.output)) return { kind: "code", chosen: false };
  return { kind: "text", chosen: false };
}

/** The host of a safe link, without "www.", for the site card. */
export function hostOf(url: string): string {
  return new URL(url).hostname.replace(/^www\./, "");
}

const PLACEHOLDER = /\{([A-Za-z][A-Za-z0-9_]{0,39})\}/g;

/** Splits prompt text into plain runs and {placeholder} runs, in order, so the placeholders can be highlighted. */
export function splitPlaceholders(text: string): { text: string; placeholder: boolean }[] {
  const parts: { text: string; placeholder: boolean }[] = [];
  let last = 0;
  for (const match of text.matchAll(PLACEHOLDER)) {
    const at = match.index ?? 0;
    if (at > last) parts.push({ text: text.slice(last, at), placeholder: false });
    parts.push({ text: match[0], placeholder: true });
    last = at + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), placeholder: false });
  return parts;
}
