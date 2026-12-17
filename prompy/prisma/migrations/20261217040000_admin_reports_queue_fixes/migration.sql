-- Review fixes for the reports queue (issue #53), after migration 20261217010000 was applied.
--
-- 1. Bulk dismiss skips reports about the acting admin's own prompts. The single
--    resolution already refused those (prompy_report_self), but the bulk function only
--    compared the actor with the reporter, so an admin could dismiss a report about their
--    own prompt through the bulk page. The own-prompt check is now part of the same
--    locked selection, so eligible reports from the same reporter are still dismissed.
-- 2. The possible-copies view returns one row per other prompt. Two versions of the same
--    other prompt can share a body hash but carry different titles, which produced the
--    prompt twice and used up the page's 20 slots. It now keeps one row per prompt pair
--    and shows the title of that prompt's newest matching version.

CREATE OR REPLACE VIEW "admin_content_matches" WITH (security_barrier = true) AS
SELECT DISTINCT ON (a."prompt_id", b."prompt_id")
    a."prompt_id",
    b."prompt_id" AS "other_prompt_id",
    op."slug" AS "other_slug",
    b."title" AS "other_title",
    op."status"::text AS "other_status",
    opr."handle"::text AS "other_owner_handle",
    op."created_at" AS "other_created_at"
FROM "prompt_revision" a
JOIN "prompt_revision" b ON b."content_hash" = a."content_hash" AND b."prompt_id" <> a."prompt_id"
JOIN "prompt" op ON op."id" = b."prompt_id"
LEFT JOIN "profile" opr ON opr."user_id" = op."owner_id"
WHERE a."content_hash" IS NOT NULL AND a."content_hash" <> ''
ORDER BY a."prompt_id", b."prompt_id", b."version" DESC, b."id" DESC;

CREATE OR REPLACE FUNCTION "prompy_admin_bulk_dismiss_reporter"(p_actor TEXT, p_reporter TEXT, p_note TEXT, p_ids UUID[])
RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_note TEXT;
    v_done UUID[];
BEGIN
    PERFORM "prompy_admin_check_admin"(p_actor);
    v_note := "prompy_admin_report_note"(p_note);
    IF p_reporter IS NULL OR p_reporter = '' OR p_ids IS NULL OR cardinality(p_ids) = 0 OR cardinality(p_ids) > 50 THEN
        RAISE EXCEPTION 'prompy_report_bulk_size' USING ERRCODE = 'check_violation';
    END IF;
    IF p_reporter = p_actor THEN
        RAISE EXCEPTION 'prompy_report_self' USING ERRCODE = 'insufficient_privilege';
    END IF;

    WITH locked AS (
        SELECT r."id" FROM "report" r
          JOIN "prompt" p ON p."id" = r."prompt_id"
         WHERE r."id" = ANY (p_ids) AND r."reporter_id" = p_reporter AND r."status" = 'open'
           AND p."owner_id" IS DISTINCT FROM p_actor
         ORDER BY r."id" FOR UPDATE OF r
    ), done AS (
        UPDATE "report" r
           SET "status" = 'dismissed', "handled_by" = p_actor, "handled_at" = CURRENT_TIMESTAMP,
               "resolution_note" = v_note, "updated_at" = CURRENT_TIMESTAMP
          FROM locked l
         WHERE r."id" = l."id"
        RETURNING r."id"
    )
    SELECT coalesce(array_agg("id"), ARRAY[]::uuid[]) INTO v_done FROM done;

    IF cardinality(v_done) > 0 THEN
        INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
        VALUES (p_actor, 'report.bulk_dismiss', 'user', p_reporter,
                jsonb_build_object('count', cardinality(v_done), 'reportIds', to_jsonb(v_done), 'noteLength', char_length(v_note)));
    END IF;
    RETURN cardinality(v_done);
END $$;
