import "server-only";
import { db } from "@/lib/db";
import { Prisma } from "@/lib/generated/prisma/client";
import type { BrowseFilters } from "@/lib/discovery/query";
import {
  CANDIDATES_PER_LEG,
  EMBEDDING_MODELS,
  HNSW_EF_SEARCH,
  type EmbeddingModelKey,
} from "@/lib/search/config";
import { toVectorLiteral } from "./embeddings";

/**
 * The two retrievers of hybrid search. Both apply the same filters inside
 * their SQL, so a filter can never empty a page after fusion, and both read
 * only public listing data: search_document is built from published
 * revisions, and every row is checked again against the live prompt row.
 */

export type Candidate = {
  id: string;
  publishedAt: Date;
  starCount: number;
  /** Semantic leg only: cosine similarity, 1 = identical. */
  similarity?: number;
};

/** WHERE conditions shared by both legs. `d` = search_document, `p` = prompt. */
export function filterConditions(filters: BrowseFilters, showSamples: boolean): Prisma.Sql {
  const conditions: Prisma.Sql[] = [
    Prisma.sql`p."visibility" = 'public'`,
    Prisma.sql`p."status" = 'published'`,
    Prisma.sql`p."published_at" IS NOT NULL`,
    // A row left over from an older revision never matches.
    Prisma.sql`p."published_revision_id" = d."revision_id"`,
  ];
  // A banned creator's prompts are unlisted until the ban ends (see publicPromptWhere).
  conditions.push(Prisma.sql`NOT EXISTS (
    SELECT 1 FROM "user" u WHERE u."id" = p."owner_id" AND u."banned"
       AND (u."ban_expires" IS NULL OR u."ban_expires" > CURRENT_TIMESTAMP))`);
  if (!showSamples) conditions.push(Prisma.sql`NOT p."is_seed"`);
  if (filters.hub) {
    conditions.push(Prisma.sql`EXISTS (
      SELECT 1 FROM "hub" h WHERE h."id" = d."hub_id" AND h."slug" = ${filters.hub} AND h."is_active")`);
  }
  if (filters.type) conditions.push(Prisma.sql`p."type" = ${filters.type}::"prompt_type"`);
  if (filters.access) conditions.push(Prisma.sql`p."access" = ${filters.access}::"access"`);
  if (filters.maxPrice !== undefined) {
    conditions.push(
      Prisma.sql`(p."access" = 'free' OR p."price_minor" <= ${filters.maxPrice * 100})`,
    );
  }
  if (filters.language) conditions.push(Prisma.sql`d."language" = ${filters.language}`);
  if (filters.tool) conditions.push(Prisma.sql`${filters.tool} = ANY(d."ai_tools")`);
  for (const slug of filters.tags ?? []) {
    conditions.push(Prisma.sql`EXISTS (
      SELECT 1 FROM "revision_tag" rt JOIN "tag" t ON t."id" = rt."tag_id"
       WHERE rt."revision_id" = d."revision_id" AND t."slug" = ${slug})`);
  }
  return Prisma.join(conditions, " AND ");
}

type Row = { id: string; published_at: Date; star_count: number; similarity?: number };
const toCandidate = (row: Row): Candidate => ({
  id: row.id,
  publishedAt: row.published_at,
  starCount: row.star_count,
  ...(row.similarity !== undefined ? { similarity: Number(row.similarity) } : {}),
});

/**
 * Full-text leg: English stemming and plain words, so "summarise" finds
 * "summary" and non-English words still match. websearch_to_tsquery accepts
 * any user input ("quotes", -minus, or) without raising errors.
 */
export async function keywordCandidates(
  q: string,
  filters: BrowseFilters,
  showSamples: boolean,
): Promise<Candidate[]> {
  const rows = await db.$queryRaw<Row[]>`
    WITH query AS (
      SELECT websearch_to_tsquery('english', ${q}) AS en, websearch_to_tsquery('simple', ${q}) AS plain
    )
    SELECT p."id"::text AS "id", p."published_at", p."star_count"
      FROM "search_document" d
      JOIN "prompt" p ON p."id" = d."prompt_id"
      CROSS JOIN query
     WHERE (d."search_tsv" @@ query.en OR d."search_tsv" @@ query.plain)
       AND ${filterConditions(filters, showSamples)}
     ORDER BY ts_rank_cd(d."search_tsv", query.en || query.plain, 32) DESC, p."star_count" DESC, p."id"
     LIMIT ${CANDIDATES_PER_LEG}`;
  return rows.map(toCandidate);
}

/**
 * The model name as a SQL literal. It must be a literal, not a bind
 * parameter, so Postgres can match the model's partial HNSW index. Only the
 * fixed names from EMBEDDING_MODELS are ever written this way.
 */
function modelLiteral(model: EmbeddingModelKey): Prisma.Sql {
  if (!EMBEDDING_MODELS.some((known) => known.key === model)) {
    throw new Error("unknown embedding model");
  }
  return Prisma.raw(`'${model}'`);
}

/**
 * Semantic leg: nearest neighbours among vectors of the same model.
 * Iterative index scans (pgvector 0.8) keep reading the HNSW index until
 * enough rows pass the filters, instead of returning a short list.
 */
export async function semanticCandidates(
  vector: number[],
  model: EmbeddingModelKey,
  filters: BrowseFilters,
  showSamples: boolean,
): Promise<Candidate[]> {
  const literal = toVectorLiteral(vector);
  const rows = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('hnsw.iterative_scan', 'relaxed_order', true)`;
    await tx.$executeRaw`SELECT set_config('hnsw.ef_search', ${String(HNSW_EF_SEARCH)}, true)`;
    return tx.$queryRaw<Row[]>`
      SELECT p."id"::text AS "id", p."published_at", p."star_count",
             1 - (e."embedding" <=> ${literal}::vector) AS "similarity"
        FROM "search_embedding" e
        JOIN "search_document" d ON d."prompt_id" = e."prompt_id"
        JOIN "prompt" p ON p."id" = d."prompt_id"
       WHERE e."model" = ${modelLiteral(model)}
         -- Only vectors of the prompt's current text; an outdated vector
         -- waits for its re-embedding job instead of matching old words.
         AND e."content_hash" = d."content_hash"
         AND ${filterConditions(filters, showSamples)}
       ORDER BY e."embedding" <=> ${literal}::vector
       LIMIT ${CANDIDATES_PER_LEG}`;
  });
  // relaxed_order may return rows slightly out of order: sort them exactly.
  return rows.map(toCandidate).sort((a, b) => (b.similarity ?? 0) - (a.similarity ?? 0));
}

/**
 * How many of the keyword matches `promptIds` have no current vector from
 * `model` yet. Meaning-based search cannot find them; keywords still do.
 */
export async function countUnindexed(model: EmbeddingModelKey, promptIds: string[]): Promise<number> {
  if (!promptIds.length) return 0;
  const rows = await db.$queryRaw<{ count: bigint }[]>`
    SELECT count(*) AS "count"
      FROM "search_document" d
     WHERE d."prompt_id" = ANY(${promptIds}::uuid[])
       AND NOT EXISTS (
         SELECT 1 FROM "search_embedding" e
          WHERE e."prompt_id" = d."prompt_id" AND e."model" = ${model}
            AND e."content_hash" = d."content_hash")`;
  return Number(rows[0]?.count ?? 0);
}
