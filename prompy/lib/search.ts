import { catalog, getCreator } from "./catalog";
import type { Access, PromptType, PublicPrompt } from "./domain";

export type CatalogFilters = {
  q?: string;
  hub?: string;
  access?: string;
  model?: string;
  language?: string;
  type?: string;
  tag?: string;
};

const stopWords = new Set([
  "a",
  "an",
  "and",
  "are",
  "for",
  "have",
  "i",
  "in",
  "is",
  "my",
  "of",
  "the",
  "to",
  "with",
]);
const intentHints: Record<string, string[]> = {
  exam: ["revision", "study", "recall"],
  pdf: ["notes", "revision"],
  tomorrow: ["revision", "study"],
  interview: ["career", "interviews"],
  job: ["career", "interviews"],
  meeting: ["meetings", "action"],
  invoice: ["accounting", "finance"],
  bug: ["code", "review"],
};

export function filterCatalog(filters: CatalogFilters): PublicPrompt[] {
  const q = (filters.q ?? "").trim().toLocaleLowerCase();
  const terms = q
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word && !stopWords.has(word));
  const filtered = catalog.filter((prompt) => {
    if (filters.hub && prompt.hub !== filters.hub) return false;
    if (filters.access && prompt.access !== (filters.access as Access))
      return false;
    if (filters.model && !prompt.models.includes(filters.model)) return false;
    if (filters.language && prompt.language !== filters.language) return false;
    if (filters.type && prompt.type !== (filters.type as PromptType))
      return false;
    if (filters.tag && !prompt.tags.includes(filters.tag)) return false;
    return true;
  });
  if (!terms.length) return filtered;
  const score = (prompt: PublicPrompt) => {
    const creator = getCreator(prompt.creatorId);
    // Search uses public metadata only. Paid prompt bodies are never indexed here.
    const fields = [
      [prompt.title, 4],
      [prompt.description, 2],
      [prompt.intendedUse, 2],
      [prompt.hub, 1],
      [creator?.name ?? "", 1],
      [prompt.tags.join(" "), 3],
      [prompt.models.join(" "), 1],
    ] as const;
    return terms.reduce((total, term) => {
      const candidates = [term, ...(intentHints[term] ?? [])];
      return (
        total +
        Math.max(
          0,
          ...fields.map(([field, weight]) =>
            candidates.some((candidate) =>
              field.toLocaleLowerCase().includes(candidate),
            )
              ? weight
              : 0,
          ),
        )
      );
    }, 0);
  };
  return filtered
    .map((prompt) => ({ prompt, relevance: score(prompt) }))
    .filter(({ relevance }) => relevance > 0)
    .sort((a, b) => b.relevance - a.relevance)
    .map(({ prompt }) => prompt);
}
