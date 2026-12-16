-- Review fixes for the admin prompt directory (issue #48).
--
-- 1. A takedown only takes a prompt that is published now. Before, the function also
--    accepted an archived prompt, so a takedown form opened while the prompt was
--    listed could land after the owner archived it (turning the owner's archive into a
--    staff takedown and removing buyer access, which only an owner's own archive
--    keeps), or land on a prompt staff had already taken down (replacing the first
--    reason). The status is checked under the row lock, in the same function.
-- 2. A restore is bound to the takedown the admin was shown: the confirm page carries a
--    version of the takedown (a hash of its reason and time), and the restore compares it
--    under the same lock. A takedown applied or replaced after the page loaded is refused
--    as stale. The admin role runs only the bound restore from now on.

CREATE OR REPLACE FUNCTION "prompy_moderation_archive"(p_prompt UUID, p_actor TEXT, p_reason TEXT)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    p "prompt";
    v_reason TEXT := "prompy_review_note"(p_reason, true);
BEGIN
    IF char_length(v_reason) > 500 THEN
        RAISE EXCEPTION 'prompy_review_note_too_long' USING ERRCODE = 'check_violation';
    END IF;
    SELECT * INTO p FROM "prompt" WHERE "id" = p_prompt FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'prompy_review_not_found' USING ERRCODE = 'no_data_found';
    END IF;
    -- Only a published prompt can be taken down. An archived one (the owner's or an
    -- earlier takedown) is left as it is: the change is stale.
    IF p."status" <> 'published' THEN
        RAISE EXCEPTION 'prompy_review_stale' USING ERRCODE = 'serialization_failure';
    END IF;
    PERFORM "prompy_review_check_reviewer"(p_actor, p."owner_id");
    PERFORM set_config('prompy.actor', 'staff', true);

    UPDATE "prompt" SET "status" = 'archived', "archived_by_staff" = true, "archive_reason" = v_reason,
           "archived_at" = CURRENT_TIMESTAMP, "updated_at" = CURRENT_TIMESTAMP
     WHERE "id" = p_prompt;
    INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
    VALUES (p_actor, 'moderation.archive', 'prompt', p_prompt::text,
            jsonb_build_object('reason', v_reason, 'was', p."status"));
END $$;

-- A version of the takedown now in force, or NULL when the prompt is not taken down by staff.
CREATE FUNCTION "prompy_admin_takedown_version"(p_actor TEXT, p_prompt UUID) RETURNS TEXT
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    p "prompt";
BEGIN
    PERFORM "prompy_admin_check_admin"(p_actor);
    SELECT * INTO p FROM "prompt" WHERE "id" = p_prompt;
    IF NOT FOUND OR p."status" <> 'archived' OR NOT p."archived_by_staff" THEN
        RETURN NULL;
    END IF;
    RETURN md5(coalesce(p."archive_reason", '') || '|' || coalesce(extract(epoch FROM p."archived_at")::text, ''));
END $$;

-- Restores a staff takedown only if it is still the one the admin saw.
CREATE FUNCTION "prompy_admin_restore_bound"(p_actor TEXT, p_prompt UUID, p_expected TEXT) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    p "prompt";
BEGIN
    PERFORM "prompy_admin_check_admin"(p_actor);
    SELECT * INTO p FROM "prompt" WHERE "id" = p_prompt FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'prompy_review_not_found' USING ERRCODE = 'no_data_found';
    END IF;
    IF p."status" <> 'archived' OR NOT p."archived_by_staff"
       OR md5(coalesce(p."archive_reason", '') || '|' || coalesce(extract(epoch FROM p."archived_at")::text, '')) IS DISTINCT FROM p_expected THEN
        RAISE EXCEPTION 'prompy_review_stale' USING ERRCODE = 'serialization_failure';
    END IF;
    PERFORM "prompy_moderation_restore"(p_prompt, p_actor);
END $$;

REVOKE EXECUTE ON FUNCTION "prompy_admin_takedown_version"(text, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "prompy_admin_restore_bound"(text, uuid, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "prompy_moderation_restore"(uuid, text) FROM "prompy_admin_site";
GRANT EXECUTE ON FUNCTION "prompy_admin_takedown_version"(text, uuid), "prompy_admin_restore_bound"(text, uuid, text) TO "prompy_admin_site";
