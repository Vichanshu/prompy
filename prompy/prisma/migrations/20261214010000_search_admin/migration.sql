-- Search admin tools (issue #9): an embedding log, a jobs view and functions
-- the separate admin website calls to queue embeddings. The admin website
-- never sees vectors or calls the embedding provider itself; to run queued
-- jobs at once it calls POST /api/internal/search-index (docs/search.md).

-- ---------------------------------------------------------------------------
-- Embedding log: one row per prompt, model and attempt. No prompt text,
-- no vectors, and errors are short reasons only (never provider responses).
-- ---------------------------------------------------------------------------

CREATE TABLE "search_embed_event" (
    "id" BIGSERIAL NOT NULL,
    "job_id" UUID,
    "prompt_id" UUID NOT NULL,
    "model" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "error" TEXT,
    "tokens" INTEGER NOT NULL DEFAULT 0,
    "duration_ms" INTEGER NOT NULL DEFAULT 0,
    "run_source" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "search_embed_event_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "search_embed_event_model_check"
        CHECK ("model" IN ('qwen3-embedding-0.6b', 'bge-m3')),
    -- embedded: vector stored; stale: text changed while embedding, nothing
    -- stored; failed: provider error; budget: daily free allowance used up.
    CONSTRAINT "search_embed_event_outcome_check"
        CHECK ("outcome" IN ('embedded', 'stale', 'failed', 'budget')),
    CONSTRAINT "search_embed_event_source_check"
        CHECK ("run_source" IN ('search', 'cron', 'script', 'admin')),
    CONSTRAINT "search_embed_event_error_length" CHECK (char_length("error") <= 200),
    CONSTRAINT "search_embed_event_numbers_check" CHECK ("tokens" >= 0 AND "duration_ms" >= 0)
);

CREATE INDEX "search_embed_event_created_at_idx" ON "search_embed_event" ("created_at");
CREATE INDEX "search_embed_event_prompt_id_idx" ON "search_embed_event" ("prompt_id", "created_at");

-- ---------------------------------------------------------------------------
-- Admin views
-- ---------------------------------------------------------------------------

-- Every embedding job, newest first by default in queries.
CREATE VIEW "search_embedding_jobs" AS
SELECT
    o."id" AS "job_id",
    (o."payload" ->> 'promptId')::uuid AS "prompt_id",
    p."slug",
    p."title",
    o."status",
    o."attempts",
    o."run_after",
    o."last_error",
    o."created_at"
FROM "job_outbox" o
LEFT JOIN LATERAL (
    SELECT pr."slug", coalesce(d."title", '') AS "title"
      FROM "prompt" pr
      LEFT JOIN "search_document" d ON d."prompt_id" = pr."id"
     WHERE pr."id"::text = o."payload" ->> 'promptId'
) p ON TRUE
WHERE o."kind" = 'search.embed';

-- The embedding log with the prompt it belongs to.
CREATE VIEW "search_embedding_log" AS
SELECT
    e."id",
    e."created_at",
    e."job_id",
    e."prompt_id",
    p."slug",
    e."model",
    e."outcome",
    e."error",
    e."tokens",
    e."duration_ms",
    e."run_source"
FROM "search_embed_event" e
LEFT JOIN "prompt" p ON p."id" = e."prompt_id";

-- ---------------------------------------------------------------------------
-- Admin functions. SECURITY DEFINER so the admin role needs no write access
-- to search tables; EXECUTE is revoked from PUBLIC and granted by hand.
-- ---------------------------------------------------------------------------

-- Queues embedding for the given prompts, or every indexed prompt when the
-- array is NULL. With p_force, existing vectors are dropped first so both
-- models embed again (for example after a model change). Queued jobs are
-- made due at once. Returns the number of prompts with a waiting job.
CREATE FUNCTION "prompy_search_admin_reindex"(p_prompt_ids uuid[] DEFAULT NULL, p_force boolean DEFAULT false)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_ids uuid[];
    v_id uuid;
    v_count integer;
BEGIN
    IF p_prompt_ids IS NULL THEN
        SELECT coalesce(array_agg("prompt_id"), '{}') INTO v_ids FROM "search_document";
    ELSE
        IF cardinality(p_prompt_ids) > 10000 THEN
            RAISE EXCEPTION 'at most 10000 prompts at a time';
        END IF;
        v_ids := p_prompt_ids;
    END IF;

    IF p_force THEN
        DELETE FROM "search_embedding" WHERE "prompt_id" = ANY(v_ids);
    END IF;

    FOREACH v_id IN ARRAY v_ids LOOP
        PERFORM "prompy_search_refresh"(v_id);
    END LOOP;

    UPDATE "job_outbox"
       SET "run_after" = CURRENT_TIMESTAMP
     WHERE "kind" = 'search.embed' AND "status" = 'pending'
       AND "payload" ->> 'promptId' = ANY(SELECT unnest(v_ids)::text);

    SELECT count(*) INTO v_count FROM "job_outbox"
     WHERE "kind" = 'search.embed' AND "status" = 'pending'
       AND "payload" ->> 'promptId' = ANY(SELECT unnest(v_ids)::text);
    RETURN v_count;
END $$;

-- Gives failed jobs a fresh set of attempts, due at once. A prompt that
-- already has a waiting job keeps that one. Returns the number re-queued.
CREATE FUNCTION "prompy_search_admin_retry_failed"()
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_count integer;
BEGIN
    WITH latest AS (
        SELECT DISTINCT ON (o."payload" ->> 'promptId') o."id"
          FROM "job_outbox" o
         WHERE o."kind" = 'search.embed' AND o."status" = 'failed'
           AND NOT EXISTS (
               SELECT 1 FROM "job_outbox" w
                WHERE w."kind" = 'search.embed' AND w."status" IN ('pending', 'running')
                  AND w."payload" ->> 'promptId' = o."payload" ->> 'promptId')
         ORDER BY o."payload" ->> 'promptId', o."created_at" DESC
    )
    UPDATE "job_outbox" o
       SET "status" = 'pending', "attempts" = 0, "run_after" = CURRENT_TIMESTAMP,
           "last_error" = 'retry requested by admin'
      FROM latest WHERE o."id" = latest."id";
    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN v_count;
END $$;

REVOKE EXECUTE ON FUNCTION "prompy_search_admin_reindex"(uuid[], boolean) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "prompy_search_admin_retry_failed"() FROM PUBLIC;
