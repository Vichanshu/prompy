import "server-only";
import { db } from "@/lib/db";
import { cardSelect, publicPromptWhere } from "@/lib/discovery/listing";
import { PAGE_SIZE, type BrowseQuery } from "@/lib/discovery/query";
import type { BrowsePageData, SearchFallbackReason, SearchInfo } from "@/lib/discovery/types";
import {
  MAX_SEARCH_RESULTS,
  MIN_SEMANTIC_SIMILARITY,
  RRF_K,
  RRF_WEIGHTS,
  SEARCHES_PER_MINUTE,
  SEMANTIC_SEARCHES_PER_MINUTE,
} from "@/lib/search/config";
import { encodeSearchCursor, searchFingerprint, type SearchMode } from "@/lib/search/cursor";
import { reciprocalRankFusion } from "@/lib/search/fusion";
import { serverCard } from "@/lib/server/discovery";
import { HttpError } from "@/lib/server/http-error";
import { countUnindexed, keywordCandidates, semanticCandidates, type Candidate } from "./legs";
import { semanticAvailability } from "./provider";
import { embedSearchQuery } from "./query-vector";
import { addToWindow } from "../rate-limit";

/**
 * Hybrid search over published public prompts: a full-text leg and a vector
 * leg, filtered alike in SQL, merged with weighted Reciprocal Rank Fusion.
 * Falls back to the keyword leg alone, and says why, when meaning-based
 * search is not set up, switched off, failing, or rate limited.
 */

/**
 * Who is searching. A visitor without an account has no id: `guestKey` is an
 * anonymous key for the rate limit, and their search is by keywords only.
 */
export type SearchViewer = { userId: string; guestKey?: never } | { userId?: never; guestKey: string };

const viewerKey = (viewer: SearchViewer) => viewer.userId ?? viewer.guestKey;

type OrderedResult = { id: string; publishedAt: Date; starCount: number };

/** Thrown when one user sends far more searches than a person could. */
export class SearchRateLimitError extends HttpError {
  constructor() {
    super(429, "You are searching very quickly. Wait a minute, then try again.");
  }
}

async function semanticVector(
  q: string,
  viewer: SearchViewer,
): Promise<{ vector: number[]; model: Parameters<typeof semanticCandidates>[1] } | { reason: SearchFallbackReason }> {
  // Meaning-based search spends the free embedding budget: accounts only.
  if (viewer.guestKey !== undefined) return { reason: "sign_in" };
  const availability = semanticAvailability();
  if (availability !== "ready") return { reason: availability };
  const used = await addToWindow(`search:semantic:${viewerKey(viewer)}`, 60);
  if (used > SEMANTIC_SEARCHES_PER_MINUTE) return { reason: "rate_limited" };
  const result = await embedSearchQuery(q);
  return result ? { vector: result.vector, model: result.model } : { reason: "unavailable" };
}

function order(results: OrderedResult[], sort: BrowseQuery["sort"]): OrderedResult[] {
  if (sort === "relevance") return results;
  const byId = (a: OrderedResult, b: OrderedResult) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const time = (row: OrderedResult) => row.publishedAt.getTime();
  return [...results].sort(
    sort === "stars"
      ? (a, b) => b.starCount - a.starCount || time(b) - time(a) || byId(a, b)
      : (a, b) => time(b) - time(a) || byId(a, b),
  );
}

export async function searchPublicPrompts(
  query: BrowseQuery,
  viewer: SearchViewer,
  options: { showSamples: boolean; pageSize?: number },
): Promise<BrowsePageData & { search: SearchInfo }> {
  const q = query.filters.q;
  if (!q) throw new Error("searchPublicPrompts needs a query");
  const pageSize = options.pageSize ?? PAGE_SIZE;

  if ((await addToWindow(`search:all:${viewerKey(viewer)}`, 60)) > SEARCHES_PER_MINUTE) {
    throw new SearchRateLimitError();
  }

  const [keyword, semantic] = await Promise.all([
    keywordCandidates(q, query.filters, options.showSamples),
    // The meaning-based leg is optional: any failure in it (rate counter,
    // query cache, provider, vector query) falls back to keywords.
    (async () => {
      try {
        const result = await semanticVector(q, viewer);
        if ("reason" in result) return result;
        const candidates = await semanticCandidates(result.vector, result.model, query.filters, options.showSamples);
        return { model: result.model, candidates };
      } catch (error) {
        console.warn(`[prompy] semantic search failed: ${(error as Error).message}`);
        return { reason: "unavailable" as const };
      }
    })(),
  ]);

  let mode: SearchMode;
  let fallbackReason: SearchFallbackReason | null = null;
  let results: OrderedResult[];
  const meta = new Map<string, Candidate>();
  for (const row of keyword) meta.set(row.id, row);

  if ("candidates" in semantic) {
    mode = "hybrid";
    const related = semantic.candidates.filter((row) => (row.similarity ?? 0) >= MIN_SEMANTIC_SIMILARITY);
    for (const row of related) meta.set(row.id, row);
    results = reciprocalRankFusion(
      { keyword, semantic: related },
      { k: RRF_K, weights: RRF_WEIGHTS, limit: MAX_SEARCH_RESULTS },
    ).map((item) => meta.get(item.id)!);
  } else {
    mode = "keyword";
    fallbackReason = semantic.reason;
    results = keyword.slice(0, MAX_SEARCH_RESULTS);
  }
  results = order(results, query.sort);

  // A page token from another search, sort or mode starts again at page 1.
  const fingerprint = searchFingerprint({ q, sort: query.sort, filters: query.filters });
  const cursor = query.searchCursor;
  const offset =
    cursor &&
    cursor.fingerprint === fingerprint &&
    cursor.mode === mode &&
    cursor.offset % pageSize === 0 &&
    cursor.offset < results.length
      ? cursor.offset
      : 0;
  const pageIds = results.slice(offset, offset + pageSize).map((row) => row.id);

  const [rows, unindexed] = await Promise.all([
    pageIds.length
      ? db.prompt.findMany({
          // Checked again: a prompt unpublished since the legs ran is dropped.
          where: { AND: [publicPromptWhere(options.showSamples), { id: { in: pageIds } }] },
          select: cardSelect,
        })
      : Promise.resolve([]),
    "candidates" in semantic
      ? countUnindexed(semantic.model, keyword.map((row) => row.id)).catch(() => 0)
      : Promise.resolve(0),
  ]);
  const byId = new Map(rows.map((row) => [row.id, row]));
  const prompts = pageIds.flatMap((id) => {
    const row = byId.get(id);
    return row ? [serverCard(row)] : [];
  });

  const token = (at: number) => encodeSearchCursor({ offset: at, fingerprint, mode });
  const next = offset + pageSize;
  return {
    prompts,
    total: results.length,
    nextCursor: next < results.length ? token(next) : null,
    // Page 1 has no token: the link back to it simply drops the cursor.
    prevCursor: offset > pageSize ? token(offset - pageSize) : null,
    hasPrevious: offset > 0,
    search: {
      mode,
      fallbackReason,
      unindexed,
      capped: results.length >= MAX_SEARCH_RESULTS,
    },
  };
}
