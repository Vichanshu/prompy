-- Hybrid search (issue #9).
--
-- * search_document gains the exact public text that is embedded (embed_text)
--   and its hash, plus intended use and hub name for keyword search.
-- * Vectors move to search_embedding: one row per prompt and model, so the
--   fallback model has its own complete index. Both models give 1024 numbers.
-- * The database keeps search_document in sync with published prompts and
--   queues embedding jobs in job_outbox, whoever changes the prompt (this app,
--   the admin website, the seed script).
-- * search_query_embedding caches query vectors by hash; api_rate_limit holds
--   fixed-window counters for search limits and the daily embedding budget.
-- * search_index_status is a read-only view for the admin website.

-- ---------------------------------------------------------------------------
-- search_document
-- ---------------------------------------------------------------------------

-- The old single vector column was never filled (0 rows had a vector).
DROP INDEX IF EXISTS "search_document_embedding_hnsw_idx";
ALTER TABLE "search_document" DROP COLUMN "embedding", DROP COLUMN "embedding_model";

ALTER TABLE "search_document"
    ADD COLUMN "intended_use" TEXT NOT NULL DEFAULT '',
    ADD COLUMN "hub_name" TEXT NOT NULL DEFAULT '',
    ADD COLUMN "embed_text" TEXT NOT NULL DEFAULT '',
    ADD COLUMN "content_hash" TEXT NOT NULL DEFAULT '';

ALTER TABLE "search_document" ADD CONSTRAINT "search_document_embed_text_length"
    CHECK (char_length("embed_text") <= 2000);

-- Rebuild the generated tsvector: titles are also indexed with the 'simple'
-- configuration so non-English titles match word for word.
DROP INDEX IF EXISTS "search_document_search_tsv_idx";
ALTER TABLE "search_document" DROP COLUMN "search_tsv";
ALTER TABLE "search_document" ADD COLUMN "search_tsv" tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('english', coalesce("title", '')), 'A') ||
    setweight(to_tsvector('simple', coalesce("title", '')), 'A') ||
    setweight(to_tsvector('english', coalesce("summary", '')), 'B') ||
    setweight(to_tsvector('simple', coalesce("tag_text", '') || ' ' || coalesce("hub_name", '')), 'C') ||
    setweight(to_tsvector('english', coalesce("intended_use", '')), 'D')
) STORED;
CREATE INDEX "search_document_search_tsv_idx" ON "search_document" USING GIN ("search_tsv");

-- ---------------------------------------------------------------------------
-- New tables
-- ---------------------------------------------------------------------------

CREATE TABLE "search_embedding" (
    "prompt_id" UUID NOT NULL,
    "model" TEXT NOT NULL,
    "content_hash" TEXT NOT NULL,
    "embedding" vector(1024) NOT NULL,
    "embedded_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "search_embedding_pkey" PRIMARY KEY ("prompt_id", "model"),
    CONSTRAINT "search_embedding_model_known" CHECK ("model" IN ('qwen3-embedding-0.6b', 'bge-m3'))
);
ALTER TABLE "search_embedding" ADD CONSTRAINT "search_embedding_prompt_id_fkey"
    FOREIGN KEY ("prompt_id") REFERENCES "search_document"("prompt_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- One HNSW index per model: a query vector is only ever compared with vectors
-- from the same model.
CREATE INDEX "search_embedding_qwen_hnsw_idx" ON "search_embedding"
    USING hnsw ("embedding" vector_cosine_ops) WHERE "model" = 'qwen3-embedding-0.6b';
CREATE INDEX "search_embedding_bge_hnsw_idx" ON "search_embedding"
    USING hnsw ("embedding" vector_cosine_ops) WHERE "model" = 'bge-m3';

CREATE TABLE "search_query_embedding" (
    "query_hash" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "embedding" vector(1024) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_used_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "search_query_embedding_pkey" PRIMARY KEY ("query_hash", "model"),
    CONSTRAINT "search_query_embedding_model_known" CHECK ("model" IN ('qwen3-embedding-0.6b', 'bge-m3')),
    CONSTRAINT "search_query_embedding_hash_format" CHECK ("query_hash" ~ '^[0-9a-f]{64}$')
);
CREATE INDEX "search_query_embedding_last_used_at_idx" ON "search_query_embedding"("last_used_at");

CREATE TABLE "api_rate_limit" (
    "key" TEXT NOT NULL,
    "window_start" TIMESTAMPTZ(3) NOT NULL,
    "count" INTEGER NOT NULL,

    CONSTRAINT "api_rate_limit_pkey" PRIMARY KEY ("key"),
    CONSTRAINT "api_rate_limit_count_nonnegative" CHECK ("count" >= 0),
    CONSTRAINT "api_rate_limit_key_length" CHECK (char_length("key") <= 200)
);
CREATE INDEX "api_rate_limit_window_start_idx" ON "api_rate_limit"("window_start");

-- At most one waiting embedding job per prompt.
CREATE UNIQUE INDEX "job_outbox_search_embed_pending_key" ON "job_outbox" (("payload" ->> 'promptId'))
    WHERE "kind" = 'search.embed' AND "status" = 'pending';

-- ---------------------------------------------------------------------------
-- Keeping search_document in sync
-- ---------------------------------------------------------------------------

-- Rebuilds one prompt's search row from its published revision, or removes it
-- when the prompt is not public and published. Only public listing fields are
-- read: never prompt_revision_body, prompt_variant_body or examples. Paid
-- prompts add only their public locked_preview teaser.
--
-- SECURITY DEFINER so the admin website's limited role can rename hubs and
-- tags without being granted access to the search tables.
CREATE FUNCTION "prompy_search_refresh"(p_prompt_id UUID) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    p RECORD;
    r RECORD;
    v_topics TEXT;
    v_tools TEXT;
    v_tool_slugs TEXT[];
    v_hub_name TEXT;
    v_embed TEXT;
    v_hash TEXT;
BEGIN
    SELECT "id", "visibility", "status", "access", "published_revision_id", "published_at"
      INTO p FROM "prompt" WHERE "id" = p_prompt_id;

    IF NOT FOUND OR p."visibility" <> 'public' OR p."status" <> 'published'
       OR p."published_revision_id" IS NULL OR p."published_at" IS NULL THEN
        DELETE FROM "search_document" WHERE "prompt_id" = p_prompt_id;
        DELETE FROM "job_outbox"
         WHERE "kind" = 'search.embed' AND "status" = 'pending'
           AND "payload" ->> 'promptId' = p_prompt_id::text;
        RETURN;
    END IF;

    SELECT "id", "title", "summary", "hub_id", "language", "intended_use", "best_model", "locked_preview"
      INTO r FROM "prompt_revision" WHERE "id" = p."published_revision_id";

    SELECT
        coalesce(string_agg(t."name", ', ' ORDER BY t."name") FILTER (WHERE t."kind" <> 'ai_tool'), ''),
        coalesce(string_agg(t."name", ', ' ORDER BY t."name") FILTER (WHERE t."kind" = 'ai_tool'), ''),
        coalesce(array_agg(t."slug" ORDER BY t."slug") FILTER (WHERE t."kind" = 'ai_tool'), ARRAY[]::TEXT[])
      INTO v_topics, v_tools, v_tool_slugs
      FROM "revision_tag" rt JOIN "tag" t ON t."id" = rt."tag_id"
     WHERE rt."revision_id" = r."id";

    -- A hidden hub has no public name.
    SELECT "name" INTO v_hub_name FROM "hub" WHERE "id" = r."hub_id" AND "is_active";

    v_embed := left(concat_ws(E'\n',
        r."title",
        nullif(btrim(r."summary"), ''),
        'Use: ' || nullif(btrim(r."intended_use"), ''),
        'Hub: ' || v_hub_name,
        'Tags: ' || nullif(v_topics, ''),
        'Works with: ' || nullif(concat_ws(', ', nullif(v_tools, ''), nullif(btrim(r."best_model"), '')), ''),
        CASE WHEN p."access" = 'paid' THEN 'Preview: ' || nullif(btrim(r."locked_preview"), '') END
    ), 2000);
    v_hash := encode(sha256(convert_to(v_embed, 'UTF8')), 'hex');

    INSERT INTO "search_document" AS d
        ("prompt_id", "revision_id", "title", "summary", "tag_text", "hub_id", "language", "access",
         "ai_tools", "intended_use", "hub_name", "embed_text", "content_hash", "indexed_at")
    VALUES
        (p_prompt_id, r."id", r."title", r."summary",
         concat_ws(' ', nullif(v_topics, ''), nullif(v_tools, ''), nullif(btrim(r."best_model"), '')),
         r."hub_id", r."language", p."access", v_tool_slugs, r."intended_use",
         coalesce(v_hub_name, ''), v_embed, v_hash, CURRENT_TIMESTAMP)
    ON CONFLICT ("prompt_id") DO UPDATE SET
        "revision_id" = EXCLUDED."revision_id",
        "title" = EXCLUDED."title",
        "summary" = EXCLUDED."summary",
        "tag_text" = EXCLUDED."tag_text",
        "hub_id" = EXCLUDED."hub_id",
        "language" = EXCLUDED."language",
        "access" = EXCLUDED."access",
        "ai_tools" = EXCLUDED."ai_tools",
        "intended_use" = EXCLUDED."intended_use",
        "hub_name" = EXCLUDED."hub_name",
        "embed_text" = EXCLUDED."embed_text",
        "content_hash" = EXCLUDED."content_hash",
        "indexed_at" = CASE WHEN d."content_hash" = EXCLUDED."content_hash"
                            THEN d."indexed_at" ELSE CURRENT_TIMESTAMP END;

    -- Queue an embedding job when any model lacks a vector of this text.
    IF (SELECT count(*) FROM "search_embedding" e
         WHERE e."prompt_id" = p_prompt_id AND e."content_hash" = v_hash) < 2 THEN
        INSERT INTO "job_outbox" ("id", "kind", "payload")
        VALUES (uuidv7(), 'search.embed', jsonb_build_object('promptId', p_prompt_id::text))
        ON CONFLICT DO NOTHING;
    END IF;
END $$;

CREATE FUNCTION "prompy_search_refresh_prompt"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    PERFORM "prompy_search_refresh"(NEW."id");
    RETURN NULL;
END $$;
CREATE TRIGGER "prompt_search_refresh"
    AFTER INSERT OR UPDATE OF "visibility", "status", "access", "published_revision_id", "published_at", "is_seed"
    ON "prompt" FOR EACH ROW EXECUTE FUNCTION "prompy_search_refresh_prompt"();

-- A published revision's text or tags changed (normally frozen; this covers
-- direct database edits by staff).
CREATE FUNCTION "prompy_search_refresh_revision"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    PERFORM "prompy_search_refresh"(p."id") FROM "prompt" p WHERE p."published_revision_id" = NEW."id";
    RETURN NULL;
END $$;
CREATE TRIGGER "prompt_revision_search_refresh"
    AFTER UPDATE OF "title", "summary", "hub_id", "language", "intended_use", "best_model", "locked_preview"
    ON "prompt_revision" FOR EACH ROW EXECUTE FUNCTION "prompy_search_refresh_revision"();

CREATE FUNCTION "prompy_search_refresh_revision_tag"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    v_revision UUID := CASE WHEN TG_OP = 'DELETE' THEN OLD."revision_id" ELSE NEW."revision_id" END;
BEGIN
    PERFORM "prompy_search_refresh"(p."id") FROM "prompt" p WHERE p."published_revision_id" = v_revision;
    RETURN NULL;
END $$;
CREATE TRIGGER "revision_tag_search_refresh"
    AFTER INSERT OR DELETE ON "revision_tag"
    FOR EACH ROW EXECUTE FUNCTION "prompy_search_refresh_revision_tag"();

-- The admin website renamed or hid a hub, or renamed a tag.
CREATE FUNCTION "prompy_search_refresh_hub"() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
    PERFORM "prompy_search_refresh"(p."id")
       FROM "prompt" p JOIN "prompt_revision" r ON r."id" = p."published_revision_id"
      WHERE r."hub_id" = NEW."id";
    RETURN NULL;
END $$;
CREATE TRIGGER "hub_search_refresh"
    AFTER UPDATE OF "name", "is_active" ON "hub"
    FOR EACH ROW WHEN (OLD."name" IS DISTINCT FROM NEW."name" OR OLD."is_active" IS DISTINCT FROM NEW."is_active")
    EXECUTE FUNCTION "prompy_search_refresh_hub"();

CREATE FUNCTION "prompy_search_refresh_tag"() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
    PERFORM "prompy_search_refresh"(p."id")
       FROM "prompt" p JOIN "revision_tag" rt ON rt."revision_id" = p."published_revision_id"
      WHERE rt."tag_id" = NEW."id";
    RETURN NULL;
END $$;
CREATE TRIGGER "tag_search_refresh"
    AFTER UPDATE OF "name", "kind" ON "tag"
    FOR EACH ROW WHEN (OLD."name" IS DISTINCT FROM NEW."name" OR OLD."kind" IS DISTINCT FROM NEW."kind")
    EXECUTE FUNCTION "prompy_search_refresh_tag"();

-- ---------------------------------------------------------------------------
-- Admin view: which model embedded which prompt. Never exposed by this app.
-- ---------------------------------------------------------------------------

CREATE VIEW "search_index_status" AS
SELECT
    d."prompt_id",
    p."slug",
    d."title",
    m."model",
    e."embedded_at",
    (e."content_hash" IS NOT NULL AND e."content_hash" = d."content_hash") AS "is_current",
    d."indexed_at" AS "text_changed_at",
    j."status" AS "job_status",
    j."attempts" AS "job_attempts",
    j."run_after" AS "job_run_after",
    j."last_error" AS "job_last_error"
FROM "search_document" d
JOIN "prompt" p ON p."id" = d."prompt_id"
CROSS JOIN (VALUES ('qwen3-embedding-0.6b'), ('bge-m3')) AS m("model")
LEFT JOIN "search_embedding" e ON e."prompt_id" = d."prompt_id" AND e."model" = m."model"
LEFT JOIN LATERAL (
    SELECT o."status", o."attempts", o."run_after", o."last_error"
      FROM "job_outbox" o
     WHERE o."kind" = 'search.embed' AND o."payload" ->> 'promptId' = d."prompt_id"::text
     ORDER BY o."created_at" DESC
     LIMIT 1
) j ON TRUE;

-- ---------------------------------------------------------------------------
-- Backfill: rebuild every search row and queue the first embeddings.
-- ---------------------------------------------------------------------------

SELECT "prompy_search_refresh"("id") FROM "prompt";
-- Rows for prompts that no longer exist in published form.
DELETE FROM "search_document" d
 WHERE NOT EXISTS (
    SELECT 1 FROM "prompt" p
     WHERE p."id" = d."prompt_id" AND p."visibility" = 'public' AND p."status" = 'published'
       AND p."published_revision_id" = d."revision_id"
 );
