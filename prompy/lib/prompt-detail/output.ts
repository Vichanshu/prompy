/**
 * Output presentation rules for the detail page: link safety, the output kind
 * when a creator did not choose one, and the site card for website outputs.
 */
import { OUTPUT_KINDS, type OutputKind, type SiteInfo } from "./types";

/** Hubs whose linked outputs are websites or apps. */
const WEBSITE_HUBS = new Set(["coding"]);

/**
 * An absolute https URL without credentials, normalised, or null. Anything
 * else (javascript:, data:, http:, relative paths) is dropped, so a bad row
 * can never become a clickable link or an image source.
 */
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

/**
 * The creator's chosen kind wins. Otherwise: a link in a coding hub is a
 * website, an image with no text is an image, code-like text is code, and
 * everything else is text.
 */
export function resolveOutputKind(input: {
  kind: string | null;
  hubSlug: string | null;
  output: string;
  visitUrl: string | null;
  imageUrl: string | null;
}): OutputKind {
  if (isOutputKind(input.kind)) return input.kind;
  if (input.visitUrl && input.hubSlug && WEBSITE_HUBS.has(input.hubSlug)) return "website";
  if (input.imageUrl && !input.output.trim()) return "image";
  if (looksLikeCode(input.output)) return "code";
  return "text";
}

export function siteInfo(visitUrl: string | null): SiteInfo | null {
  if (!visitUrl) return null;
  const url = new URL(visitUrl);
  return { host: url.hostname.replace(/^www\./, ""), iconUrl: `${url.origin}/favicon.ico` };
}
