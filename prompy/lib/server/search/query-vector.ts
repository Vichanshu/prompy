import "server-only";
import { createHash } from "node:crypto";
import { db } from "@/lib/db";
import {
  DAILY_EMBED_TOKEN_BUDGET,
  EMBEDDING_MODELS,
  QUERY_EMBED_TIMEOUT_MS,
  type EmbeddingModel,
  type EmbeddingModelKey,
} from "@/lib/search/config";
import { cacheKeyText, estimateTokens } from "@/lib/search/text";
import { toVectorLiteral } from "./embeddings";
import { embeddingClient } from "./provider";
import { reserveEmbeddingBudget } from "./rate-limit";

/**
 * Turns a search query into a vector, trying each model in order:
 * memory cache, database cache, then Cloudflare. A model that keeps failing
 * is skipped for a minute on this server (circuit breaker) so a provider
 * outage does not slow every search.
 */

export type QueryVector = { model: EmbeddingModelKey; vector: number[] };

const MEMORY_LIMIT = 500;
const MEMORY_TTL_MS = 10 * 60_000;
const memory = new Map<string, { vector: number[]; expires: number }>();

const BREAKER_THRESHOLD = 3;
const BREAKER_COOLDOWN_MS = 60_000;
const breakers = new Map<EmbeddingModelKey, { failures: number; openUntil: number }>();

/** sha256 of model, instruction and lower-cased query; the text is never stored. */
export function queryHash(model: EmbeddingModel, query: string): string {
  return createHash("sha256")
    .update(`${model.key}\n${model.queryInstruction ?? ""}\n${cacheKeyText(query)}`)
    .digest("hex");
}

function remember(key: string, vector: number[]) {
  if (memory.size >= MEMORY_LIMIT) {
    // Maps keep insertion order: drop the oldest entry.
    memory.delete(memory.keys().next().value!);
  }
  memory.set(key, { vector, expires: Date.now() + MEMORY_TTL_MS });
}

function recall(key: string): number[] | null {
  const hit = memory.get(key);
  if (!hit) return null;
  if (hit.expires < Date.now()) {
    memory.delete(key);
    return null;
  }
  return hit.vector;
}

async function fromDatabase(hash: string, model: EmbeddingModelKey): Promise<number[] | null> {
  const rows = await db.$queryRaw<{ embedding: string }[]>`
    UPDATE "search_query_embedding"
       SET "last_used_at" = CASE WHEN "last_used_at" < CURRENT_TIMESTAMP - INTERVAL '1 day'
                                 THEN CURRENT_TIMESTAMP ELSE "last_used_at" END
     WHERE "query_hash" = ${hash} AND "model" = ${model}
    RETURNING "embedding"::text AS "embedding"`;
  const text = rows[0]?.embedding;
  return text ? (JSON.parse(text) as number[]) : null;
}

async function saveToDatabase(hash: string, model: EmbeddingModelKey, vector: number[]) {
  await db.$executeRaw`
    INSERT INTO "search_query_embedding" ("query_hash", "model", "embedding")
    VALUES (${hash}, ${model}, ${toVectorLiteral(vector)}::vector)
    ON CONFLICT ("query_hash", "model") DO NOTHING`;
}

const breakerOpen = (model: EmbeddingModelKey) =>
  (breakers.get(model)?.openUntil ?? 0) > Date.now();

function recordResult(model: EmbeddingModelKey, ok: boolean) {
  if (ok) {
    breakers.delete(model);
    return;
  }
  const state = breakers.get(model) ?? { failures: 0, openUntil: 0 };
  state.failures += 1;
  if (state.failures >= BREAKER_THRESHOLD) {
    state.openUntil = Date.now() + BREAKER_COOLDOWN_MS;
    state.failures = 0;
  }
  breakers.set(model, state);
}

/**
 * A vector for the query from the first model that answers, or null when
 * none can (provider down, budget used up). Never throws for provider errors.
 */
export async function embedSearchQuery(query: string): Promise<QueryVector | null> {
  const client = embeddingClient();
  if (!client) return null;
  for (const model of EMBEDDING_MODELS) {
    const hash = queryHash(model, query);
    const memoryKey = `${model.key}:${hash}`;
    const cached = recall(memoryKey);
    if (cached) return { model: model.key, vector: cached };
    const stored = await fromDatabase(hash, model.key).catch((error: Error) => {
      console.warn(`[prompy] could not read the search query cache: ${error.message}`);
      return null;
    });
    if (stored) {
      remember(memoryKey, stored);
      return { model: model.key, vector: stored };
    }
    if (breakerOpen(model.key)) continue;
    if (!(await reserveEmbeddingBudget(estimateTokens(query), DAILY_EMBED_TOKEN_BUDGET))) {
      // Out of today's free allowance: no model can be called.
      return null;
    }
    let vector: number[];
    try {
      vector = await client.embedQuery(model, query, QUERY_EMBED_TIMEOUT_MS);
    } catch (error) {
      recordResult(model.key, false);
      console.warn(`[prompy] search query embedding failed: ${(error as Error).message}`);
      continue;
    }
    recordResult(model.key, true);
    remember(memoryKey, vector);
    // A failed cache write must not throw away a good vector.
    await saveToDatabase(hash, model.key, vector).catch((error: Error) =>
      console.warn(`[prompy] could not cache a search query vector: ${error.message}`),
    );
    return { model: model.key, vector };
  }
  return null;
}

/** Tests only: forget cached vectors and breaker state. */
export function resetQueryVectorState() {
  memory.clear();
  breakers.clear();
}

/** Deletes cached query vectors unused for `days` days. */
export async function pruneQueryVectors(days: number): Promise<number> {
  return db.$executeRaw`
    DELETE FROM "search_query_embedding"
     WHERE "last_used_at" < CURRENT_TIMESTAMP - make_interval(days => ${days})`;
}
