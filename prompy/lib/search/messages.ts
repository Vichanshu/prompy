import type { SearchInfo } from "@/lib/discovery/types";

/**
 * What the results line says about how a search was answered. Plain words
 * only: never a model, provider or index detail.
 */
export function searchModeText(search: SearchInfo): string {
  if (search.mode === "hybrid") return "Matching by meaning and keywords";
  switch (search.fallbackReason) {
    case "not_configured":
      return "Keyword search only: meaning-based search is not set up on this site";
    case "disabled":
      return "Keyword search only: meaning-based search is switched off for now";
    case "sign_in":
      return "Keyword search only: sign in to also search by meaning";
    case "rate_limited":
      return "Keyword search only for a minute: you have searched a lot in a short time";
    default:
      return "Keyword search only: meaning-based search is unavailable right now";
  }
}

/**
 * A note when some keyword matches have not been indexed for meaning yet:
 * they appear because of their words, not their meaning.
 */
export function unindexedText(search: SearchInfo): string | null {
  if (search.mode !== "hybrid" || search.unindexed <= 0) return null;
  return search.unindexed === 1
    ? "1 of these matches is found by its words only until it is indexed for meaning."
    : `${search.unindexed} of these matches are found by their words only until they are indexed for meaning.`;
}
