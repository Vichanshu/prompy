/**
 * Tuning constants for hybrid search. Pure values, shared by the server code
 * and the unit tests. See docs/search.md for why each value was chosen.
 */

/** Reciprocal Rank Fusion constant (the RRF paper's default). */
export const RRF_K = 60;
/** Weight of each retriever in the fused score. */
export const RRF_WEIGHTS = { keyword: 1, semantic: 1 } as const;
/** Candidates each retriever returns before fusion. */
export const CANDIDATES_PER_LEG = 100;
/** Most fused results a search can page through. */
export const MAX_SEARCH_RESULTS = 200;
/**
 * Lowest cosine similarity a semantic candidate needs. A vector index always
 * returns its nearest rows, related or not; this keeps unrelated prompts out
 * when the keyword leg finds nothing.
 */
export const MIN_SEMANTIC_SIMILARITY = 0.3;
/** hnsw.ef_search for the semantic leg (pgvector's default is 40). */
export const HNSW_EF_SEARCH = 100;

/** Longest query text kept, in characters (same as the browse form). */
export const MAX_QUERY_WORDS = 16;

/**
 * Embedding models, in the order search tries them. The keys are stored in
 * search_embedding.model; they never appear in anything a user sees.
 */
export const EMBEDDING_MODELS = [
  {
    key: "qwen3-embedding-0.6b",
    cloudflareId: "@cf/qwen/qwen3-embedding-0.6b",
    /** Qwen3 embeds queries with a task instruction; documents without one. */
    queryInstruction: "Given a search for AI prompts, retrieve prompt listings that fit the request",
  },
  {
    key: "bge-m3",
    cloudflareId: "@cf/baai/bge-m3",
    queryInstruction: null,
  },
] as const;

export type EmbeddingModelKey = (typeof EMBEDDING_MODELS)[number]["key"];
export type EmbeddingModel = (typeof EMBEDDING_MODELS)[number];

export const EMBEDDING_DIMENSIONS = 1024;
/** Texts per embedding request (Cloudflare allows 32 for Qwen3). */
export const EMBED_BATCH_SIZE = 16;
/** Time allowed for one query embedding before trying the next model. */
export const QUERY_EMBED_TIMEOUT_MS = 1500;
/** Time allowed for one batch of document embeddings. */
export const DOCUMENT_EMBED_TIMEOUT_MS = 20_000;

/**
 * Daily embedding budget in estimated tokens, across indexing and queries.
 * Cloudflare's free plan gives 10,000 Neurons a day, about 9.3M tokens for
 * these models; stopping at 7M keeps Prompy inside the free tier.
 */
export const DAILY_EMBED_TOKEN_BUDGET = 7_000_000;

/** Per-user limits, per minute. */
export const SEMANTIC_SEARCHES_PER_MINUTE = 30;
export const SEARCHES_PER_MINUTE = 120;

/** Indexing jobs. */
export const JOB_MAX_ATTEMPTS = 8;
/** A claimed job whose worker died is retried after this lease. */
export const JOB_LEASE_MINUTES = 10;
/** Jobs a search request may index after its response is sent. */
export const JOBS_AFTER_SEARCH = 16;
/** Query vectors unused for this long are deleted. */
export const QUERY_CACHE_DAYS = 30;
