import { MAX_QUERY_WORDS } from "./config";

/**
 * Cleans a search box value: Unicode-normalised (NFKC), control characters
 * removed, whitespace collapsed, at most MAX_QUERY_WORDS words. Case is kept
 * for display; `cacheKeyText` lower-cases it for caching.
 */
export function cleanQuery(value: string, maxLength: number): string {
  const text = value
    .normalize("NFKC")
    .replace(/[\p{Cc}\p{Cf}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength)
    .trim();
  return text.split(" ").slice(0, MAX_QUERY_WORDS).join(" ");
}

/** The form of a query used for the embedding cache: case-insensitive. */
export const cacheKeyText = (query: string) => query.toLocaleLowerCase("en");

/**
 * A deliberately high estimate of the tokens a text costs (about three
 * characters per token), so the daily budget is never underestimated.
 */
export const estimateTokens = (text: string) => Math.ceil(text.length / 3) + 8;
