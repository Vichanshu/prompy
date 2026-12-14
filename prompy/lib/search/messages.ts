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
    case "rate_limited":
      return "Keyword search only for a minute: you have searched a lot in a short time";
    default:
      return "Keyword search only: meaning-based search is unavailable right now";
  }
}

/** A note for prompts that keyword search finds but meaning search cannot yet. */
export function unindexedText(search: SearchInfo): string | null {
  if (search.mode !== "hybrid" || search.unindexed <= 0) return null;
  return search.unindexed === 1
    ? "1 recently published prompt is matched by keywords only until it is indexed."
    : `${search.unindexed} recently published prompts are matched by keywords only until they are indexed.`;
}
