-- Review fix for 20261219020000_admin_self_review (CodeRabbit on PR 112). Applied after it.
--
-- A bulk dismiss writes one audit entry for the whole batch, with no promptId, so the trigger that
-- marks "ownPrompt" cannot see it. Now that an admin's bulk dismiss includes reports about their own
-- prompts, the function marks the entry itself, and only when a report that was actually dismissed
-- (not merely selected) is about a prompt the actor owns. A batch with none stays unmarked.
-- Same signature, so the grants stay.
CREATE OR REPLACE FUNCTION public.prompy_admin_bulk_dismiss_reporter(p_actor text, p_reporter text, p_note text, p_ids uuid[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_note TEXT;
    v_done UUID[];
    v_own BOOLEAN;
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
        -- Marked only when a report that was really dismissed is about the actor's own prompt.
        SELECT EXISTS (SELECT 1 FROM "report" r JOIN "prompt" p ON p."id" = r."prompt_id" WHERE r."id" = ANY (v_done) AND p."owner_id" = p_actor) INTO v_own;
        INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
        VALUES (p_actor, 'report.bulk_dismiss', 'user', p_reporter,
                jsonb_build_object('count', cardinality(v_done), 'reportIds', to_jsonb(v_done), 'noteLength', char_length(v_note))
                || CASE WHEN v_own THEN jsonb_build_object('ownPrompt', true) ELSE '{}'::jsonb END);
    END IF;
    RETURN cardinality(v_done);
END $function$;
