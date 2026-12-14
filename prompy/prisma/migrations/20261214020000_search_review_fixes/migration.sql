-- CodeRabbit review fixes for search (PR 33).
--
-- 1. SECURITY DEFINER functions search pg_temp last, so a caller's temporary
--    table cannot stand in for job_outbox or a search table.
-- 2. prompy_search_refresh locks the hub row it reads (FOR SHARE), so a hub
--    rename that commits during a publication cannot leave the old name.
--    Prompts are deliberately not locked here: hub and tag renames refresh
--    many prompts, and locking them would deadlock against owners' edits,
--    which hold the prompt row FOR UPDATE. Instead, the indexer only embeds
--    documents whose prompt is still public and published (lib/server/search/
--    indexer.ts), and both search legs already require that.

CREATE OR REPLACE FUNCTION "prompy_search_refresh"(p_prompt_id UUID) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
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
    -- FOR SHARE: a concurrent hub rename waits until this transaction ends,
    -- and its own refresh then sees this prompt and writes the new name.
    SELECT "name" INTO v_hub_name FROM "hub" WHERE "id" = r."hub_id" AND "is_active" FOR SHARE;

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


ALTER FUNCTION "prompy_search_refresh_hub"() SET search_path = public, pg_temp;
ALTER FUNCTION "prompy_search_refresh_tag"() SET search_path = public, pg_temp;
ALTER FUNCTION "prompy_search_admin_reindex"(uuid[], boolean) SET search_path = public, pg_temp;
ALTER FUNCTION "prompy_search_admin_retry_failed"() SET search_path = public, pg_temp;
