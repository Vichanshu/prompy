import "server-only";
import { db } from "@/lib/db";
import {
  DAILY_EMBED_TOKEN_BUDGET,
  DOCUMENT_EMBED_TIMEOUT_MS,
  EMBED_BATCH_SIZE,
  EMBEDDING_MODELS,
  JOB_LEASE_MINUTES,
  JOB_MAX_ATTEMPTS,
  type EmbeddingModelKey,
} from "@/lib/search/config";
import { estimateTokens } from "@/lib/search/text";
import { EmbeddingError, toVectorLiteral } from "./embeddings";
import { embeddingClient } from "./provider";
import { reserveEmbeddingBudget } from "./rate-limit";

/**
 * Embedding jobs. The database queues one `search.embed` job per prompt when
 * its public search text changes (prompy_search_refresh). This module claims
 * due jobs, embeds the text with every model that lacks a current vector, and
 * records the outcome. It is run after searches, by the daily cron route, by
 * the admin website through the same route, and by `npm run search:index`.
 * Every attempt is written to search_embed_event for the admin log.
 */

export const JOB_KIND = "search.embed";

type ClaimedJob = { id: string; promptId: string; attempts: number };
type Doc = { promptId: string; embedText: string; contentHash: string; models: string[] };

/** What started a run; shown in the admin log. Matches a CHECK in SQL. */
export type IndexRunSource = "search" | "cron" | "script" | "admin";
type EmbedEvent = {
  jobId: string;
  promptId: string;
  model: EmbeddingModelKey;
  outcome: "embedded" | "stale" | "failed" | "budget";
  error: string | null;
  tokens: number;
  durationMs: number;
};

export type IndexRunResult = {
  claimed: number;
  done: number;
  retried: number;
  failed: number;
  /** True when today's free allowance stopped the run. */
  budgetReached: boolean;
};

/** Minutes to wait before retry number `attempt` (1-based): 1, 2, 4, 8, 16, then hourly. */
export const retryDelayMinutes = (attempt: number) =>
  attempt >= 6 ? 60 : 2 ** Math.max(0, attempt - 1);

/**
 * Claims up to `limit` due jobs. SKIP LOCKED means two servers never claim
 * the same job; the lease means a job whose server died is retried later.
 */
async function claimJobs(limit: number): Promise<ClaimedJob[]> {
  const rows = await db.$queryRaw<{ id: string; prompt_id: string | null; attempts: number }[]>`
    UPDATE "job_outbox" o
       SET "status" = 'running',
           "attempts" = o."attempts" + 1,
           "run_after" = CURRENT_TIMESTAMP + make_interval(mins => ${JOB_LEASE_MINUTES})
     WHERE o."id" IN (
        SELECT "id" FROM "job_outbox"
         WHERE "kind" = ${JOB_KIND}
           AND "status" IN ('pending', 'running')
           AND "run_after" <= CURRENT_TIMESTAMP
         ORDER BY "run_after", "id"
         LIMIT ${limit}
         FOR UPDATE SKIP LOCKED)
    RETURNING o."id"::text AS "id", o."payload" ->> 'promptId' AS "prompt_id", o."attempts"`;
  return rows.map((row) => ({ id: row.id, promptId: row.prompt_id ?? "", attempts: row.attempts }));
}

async function loadDocs(promptIds: string[]): Promise<Map<string, Doc>> {
  const ids = promptIds.filter((id) => /^[0-9a-f-]{36}$/i.test(id));
  if (!ids.length) return new Map();
  const rows = await db.$queryRaw<
    { prompt_id: string; embed_text: string; content_hash: string; models: string[] | null }[]
  >`
    SELECT d."prompt_id"::text AS "prompt_id", d."embed_text", d."content_hash",
           array_agg(e."model") FILTER (WHERE e."model" IS NOT NULL) AS "models"
      FROM "search_document" d
      LEFT JOIN "search_embedding" e
        ON e."prompt_id" = d."prompt_id" AND e."content_hash" = d."content_hash"
     WHERE d."prompt_id" = ANY(${ids}::uuid[])
     GROUP BY d."prompt_id"`;
  return new Map(
    rows.map((row) => [
      row.prompt_id,
      { promptId: row.prompt_id, embedText: row.embed_text, contentHash: row.content_hash, models: row.models ?? [] },
    ]),
  );
}

/**
 * Stores a vector only if the prompt's text is still the text that was
 * embedded. When the text changed meanwhile, nothing is written and the
 * newer job embeds the new text.
 */
async function saveVector(doc: Doc, model: EmbeddingModelKey, vector: number[]): Promise<boolean> {
  const stored = await db.$executeRaw`
    INSERT INTO "search_embedding" ("prompt_id", "model", "content_hash", "embedding", "embedded_at")
    SELECT d."prompt_id", ${model}, d."content_hash", ${toVectorLiteral(vector)}::vector, CURRENT_TIMESTAMP
      FROM "search_document" d
     WHERE d."prompt_id" = ${doc.promptId}::uuid AND d."content_hash" = ${doc.contentHash}
    ON CONFLICT ("prompt_id", "model") DO UPDATE SET
      "content_hash" = EXCLUDED."content_hash",
      "embedding" = EXCLUDED."embedding",
      "embedded_at" = EXCLUDED."embedded_at"`;
  return stored > 0;
}

/** Writes the admin log in one statement. Logging never fails a run. */
async function logEvents(events: EmbedEvent[], source: IndexRunSource) {
  if (!events.length) return;
  try {
    await db.$executeRaw`
      INSERT INTO "search_embed_event"
        ("job_id", "prompt_id", "model", "outcome", "error", "tokens", "duration_ms", "run_source")
      SELECT j, p, m, o, e, t, d, ${source}
        FROM unnest(
          ${events.map((x) => x.jobId)}::uuid[], ${events.map((x) => x.promptId)}::uuid[],
          ${events.map((x) => x.model)}::text[], ${events.map((x) => x.outcome)}::text[],
          ${events.map((x) => x.error?.slice(0, 200) ?? null)}::text[],
          ${events.map((x) => x.tokens)}::int[], ${events.map((x) => x.durationMs)}::int[]
        ) AS u(j, p, m, o, e, t, d)`;
  } catch (error) {
    console.warn(`[prompy] could not write the embedding log: ${(error as Error).message}`);
  }
}

const safeReason = (error: unknown) =>
  error instanceof EmbeddingError ? error.message : "embedding failed";

async function finishJob(job: ClaimedJob, outcome: { ok: true } | { ok: false; reason: string; retry: boolean; delayMinutes?: number }) {
  if (outcome.ok) {
    await db.$executeRaw`
      UPDATE "job_outbox" SET "status" = 'done', "last_error" = NULL WHERE "id" = ${job.id}::uuid`;
    return;
  }
  const giveUp = !outcome.retry || job.attempts >= JOB_MAX_ATTEMPTS;
  const delay = outcome.delayMinutes ?? retryDelayMinutes(job.attempts);
  // A pending job for the same prompt may already exist (the text changed
  // again); the unique index then makes this one finish instead of waiting.
  try {
    await db.$executeRaw`
      UPDATE "job_outbox"
         SET "status" = ${giveUp ? "failed" : "pending"}::"job_status",
             "last_error" = ${outcome.reason.slice(0, 200)},
             "run_after" = CURRENT_TIMESTAMP + make_interval(mins => ${delay})
       WHERE "id" = ${job.id}::uuid`;
  } catch {
    await db.$executeRaw`
      UPDATE "job_outbox" SET "status" = 'done', "last_error" = 'superseded by a newer job'
       WHERE "id" = ${job.id}::uuid`;
  }
}

/** Minutes until 00:00 UTC, when the daily allowance resets. */
function minutesToUtcMidnight() {
  const now = new Date();
  const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return Math.max(1, Math.ceil((midnight - now.getTime()) / 60_000));
}

/**
 * Claims and processes up to `limit` jobs. Safe to run from several places
 * at once. Never throws for provider errors; they are recorded on the job.
 */
export async function runSearchIndexJobs(
  limit: number,
  source: IndexRunSource,
): Promise<IndexRunResult> {
  const result: IndexRunResult = { claimed: 0, done: 0, retried: 0, failed: 0, budgetReached: false };
  const client = embeddingClient();
  if (!client || limit <= 0) return result;

  const jobs = await claimJobs(limit);
  result.claimed = jobs.length;
  if (!jobs.length) return result;
  const docs = await loadDocs(jobs.map((job) => job.promptId));

  // Errors per job and model; a job is done when every model succeeded.
  const errors = new Map<string, string>();
  const jobIds = new Map(jobs.map((job) => [job.promptId, job.id]));
  const events: EmbedEvent[] = [];
  let budgetReached = false;
  const event = (doc: Doc, model: EmbeddingModelKey, outcome: EmbedEvent["outcome"], durationMs: number, error: string | null = null) =>
    events.push({
      jobId: jobIds.get(doc.promptId)!,
      promptId: doc.promptId,
      model,
      outcome,
      error,
      tokens: outcome === "budget" ? 0 : estimateTokens(doc.embedText),
      durationMs,
    });

  for (const model of EMBEDDING_MODELS) {
    const todo = jobs
      .map((job) => docs.get(job.promptId))
      .filter((doc): doc is Doc => Boolean(doc && doc.embedText && !doc.models.includes(model.key)));
    for (let start = 0; start < todo.length; start += EMBED_BATCH_SIZE) {
      const batch = todo.slice(start, start + EMBED_BATCH_SIZE);
      const tokens = batch.reduce((sum, doc) => sum + estimateTokens(doc.embedText), 0);
      if (budgetReached || !(await reserveEmbeddingBudget(tokens, DAILY_EMBED_TOKEN_BUDGET))) {
        budgetReached = true;
        for (const doc of batch) {
          errors.set(doc.promptId, "daily free allowance reached");
          event(doc, model.key, "budget", 0, "daily free allowance reached");
        }
        continue;
      }
      const started = Date.now();
      try {
        const vectors = await client.embedDocuments(model, batch.map((doc) => doc.embedText), DOCUMENT_EMBED_TIMEOUT_MS);
        const durationMs = Date.now() - started;
        for (const [index, doc] of batch.entries()) {
          const stored = await saveVector(doc, model.key, vectors[index]!);
          event(doc, model.key, stored ? "embedded" : "stale", durationMs);
        }
      } catch (error) {
        const reason = safeReason(error);
        for (const doc of batch) {
          errors.set(doc.promptId, reason);
          event(doc, model.key, "failed", Date.now() - started, reason);
        }
      }
    }
  }

  for (const job of jobs) {
    const reason = errors.get(job.promptId);
    if (!reason) {
      // Done, including jobs whose prompt was unpublished meanwhile.
      await finishJob(job, { ok: true });
      result.done += 1;
    } else if (budgetReached && reason === "daily free allowance reached") {
      await finishJob(job, { ok: false, reason, retry: true, delayMinutes: minutesToUtcMidnight() });
      // Waiting for the allowance is not a failed attempt.
      await db.$executeRaw`UPDATE "job_outbox" SET "attempts" = greatest("attempts" - 1, 0) WHERE "id" = ${job.id}::uuid`;
      result.retried += 1;
    } else {
      await finishJob(job, { ok: false, reason, retry: true });
      if (job.attempts >= JOB_MAX_ATTEMPTS) result.failed += 1;
      else result.retried += 1;
    }
  }
  await logEvents(events, source);
  result.budgetReached = budgetReached;
  return result;
}

let lastAfterSearchRun = 0;
let running = false;

/**
 * Best-effort indexing after a search response. At most once every 30
 * seconds per server, and never two at once; jobs it does not finish stay
 * queued for the next run.
 */
export async function indexAfterSearch(limit: number): Promise<void> {
  const now = Date.now();
  if (running || now - lastAfterSearchRun < 30_000) return;
  running = true;
  lastAfterSearchRun = now;
  try {
    await runSearchIndexJobs(limit, "search");
  } catch (error) {
    console.warn(`[prompy] search indexing after a search failed: ${(error as Error).message}`);
  } finally {
    running = false;
  }
}

/** Removes finished jobs older than a week so the outbox stays small. */
export async function pruneFinishedJobs(): Promise<number> {
  return db.$executeRaw`
    DELETE FROM "job_outbox"
     WHERE "kind" = ${JOB_KIND} AND "status" = 'done' AND "created_at" < CURRENT_TIMESTAMP - INTERVAL '7 days'`;
}

/** Removes embedding log rows older than `days`. */
export async function pruneEmbedLog(days: number): Promise<number> {
  return db.$executeRaw`
    DELETE FROM "search_embed_event" WHERE "created_at" < CURRENT_TIMESTAMP - make_interval(days => ${days})`;
}

/** Counts for the cron route and the script (no prompt or model details). */
export async function searchIndexBacklog(): Promise<{ pending: number; failed: number }> {
  const rows = await db.$queryRaw<{ status: string; count: bigint }[]>`
    SELECT "status"::text AS "status", count(*) AS "count" FROM "job_outbox"
     WHERE "kind" = ${JOB_KIND} AND "status" IN ('pending', 'running', 'failed')
     GROUP BY "status"`;
  const count = (status: string) => Number(rows.find((row) => row.status === status)?.count ?? 0);
  return { pending: count("pending") + count("running"), failed: count("failed") };
}
