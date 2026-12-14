/**
 * Weighted Reciprocal Rank Fusion (Cormack, Clarke and Buettcher, 2009).
 *
 * Each retriever contributes weight / (k + rank) for every item it returned,
 * with rank starting at 1. Ranks, not raw scores, are combined, so a keyword
 * rank score and a cosine distance never have to be put on one scale.
 */

export type RankedItem = {
  id: string;
  /** Used only to break exact ties: more stars first. */
  starCount: number;
};

export type FusedItem = {
  id: string;
  score: number;
  /** 1-based position in each list, or null when that list missed it. */
  keywordRank: number | null;
  semanticRank: number | null;
  starCount: number;
};

export function reciprocalRankFusion(
  lists: { keyword: readonly RankedItem[]; semantic: readonly RankedItem[] },
  options: { k: number; weights: { keyword: number; semantic: number }; limit: number },
): FusedItem[] {
  const byId = new Map<string, FusedItem>();
  const add = (items: readonly RankedItem[], leg: "keyword" | "semantic") => {
    const seen = new Set<string>();
    let rank = 0;
    for (const item of items) {
      // A list that repeats an id counts it once, at its best rank.
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      rank += 1;
      const entry =
        byId.get(item.id) ??
        { id: item.id, score: 0, keywordRank: null, semanticRank: null, starCount: item.starCount };
      entry.score += options.weights[leg] / (options.k + rank);
      if (leg === "keyword") entry.keywordRank = rank;
      else entry.semanticRank = rank;
      byId.set(item.id, entry);
    }
  };
  add(lists.keyword, "keyword");
  add(lists.semantic, "semantic");

  const missing = Number.MAX_SAFE_INTEGER;
  return [...byId.values()]
    .sort(
      (a, b) =>
        b.score - a.score ||
        (a.keywordRank ?? missing) - (b.keywordRank ?? missing) ||
        b.starCount - a.starCount ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    )
    .slice(0, Math.max(0, options.limit));
}
