-- Admin website staff roles and audited staff actions (issue #43).
--
-- 1. Reviewers can review and take prompts down (they could not before: the
--    check accepted admins only). Restoring a taken-down prompt stays with
--    admins. Nobody ever acts on their own prompt.
-- 2. Three more audited staff functions for the superadmin: switch a login off
--    or on, sign a person out everywhere, and send a fresh invite (the way to
--    "reset" a login, since staff have no authenticator app to reset).
--
-- Nothing here changes a table; it replaces two functions and adds three.

-- Review and takedown: an unbanned reviewer, admin or superadmin who does not own the prompt.
CREATE OR REPLACE FUNCTION "prompy_review_check_reviewer"(p_reviewer TEXT, p_owner TEXT) RETURNS void
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM "user" u
         WHERE u."id" = p_reviewer
           AND string_to_array(replace(coalesce(u."role", ''), ' ', ''), ',') && ARRAY['reviewer', 'admin', 'superadmin']
           AND NOT (coalesce(u."banned", false)
                    AND (u."ban_expires" IS NULL OR u."ban_expires" > CURRENT_TIMESTAMP))
    ) THEN
        RAISE EXCEPTION 'prompy_review_not_staff' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF p_owner IS NOT DISTINCT FROM p_reviewer THEN
        RAISE EXCEPTION 'prompy_review_self' USING ERRCODE = 'insufficient_privilege';
    END IF;
END $$;

-- Restoring a takedown is for admins only (a reviewer can take down, not undo it).
CREATE OR REPLACE FUNCTION "prompy_moderation_restore"(p_prompt UUID, p_actor TEXT)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    p "prompt";
BEGIN
    SELECT * INTO p FROM "prompt" WHERE "id" = p_prompt FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'prompy_review_not_found' USING ERRCODE = 'no_data_found';
    END IF;
    IF p."status" <> 'archived' OR p."published_revision_id" IS NULL OR p."visibility" <> 'public' THEN
        RAISE EXCEPTION 'prompy_review_stale' USING ERRCODE = 'serialization_failure';
    END IF;
    PERFORM "prompy_admin_check_admin"(p_actor);
    PERFORM "prompy_review_check_reviewer"(p_actor, p."owner_id");
    PERFORM set_config('prompy.actor', 'staff', true);

    UPDATE "prompt" SET "status" = 'published', "archived_by_staff" = false, "archive_reason" = NULL,
           "archived_at" = NULL, "updated_at" = CURRENT_TIMESTAMP
     WHERE "id" = p_prompt;
    INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
    VALUES (p_actor, 'moderation.restore', 'prompt', p_prompt::text, '{}'::jsonb);
END $$;

-- ---------------------------------------------------------------------------
-- Staff management (superadmin only, audited, one transaction each).
-- A target must be a staff login that is not the superadmin and not the actor.
-- ---------------------------------------------------------------------------

-- Switches a login off (ends sessions and open invites) or back on (clears its
-- locks; the person must still hold a staff role to get in).
CREATE FUNCTION "prompy_admin_set_login_disabled"(p_actor TEXT, p_target TEXT, p_disabled BOOLEAN) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_role TEXT;
    v_admin TEXT;
BEGIN
    PERFORM "prompy_admin_check_superadmin"(p_actor);
    SELECT u."role", a."id" INTO v_role, v_admin FROM "user" u
      JOIN "admin_user" a ON a."prompy_user_id" = u."id"
     WHERE u."id" = p_target FOR UPDATE OF u;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'prompy_admin_staff_not_found' USING ERRCODE = 'no_data_found';
    END IF;
    IF 'superadmin' = ANY (string_to_array(replace(coalesce(v_role, ''), ' ', ''), ',')) OR p_target = p_actor THEN
        RAISE EXCEPTION 'prompy_admin_superadmin_fixed' USING ERRCODE = 'insufficient_privilege';
    END IF;

    IF p_disabled THEN
        UPDATE "admin_user" SET "disabled_at" = coalesce("disabled_at", CURRENT_TIMESTAMP),
               "updated_at" = CURRENT_TIMESTAMP WHERE "id" = v_admin;
        DELETE FROM "admin_session" WHERE "user_id" = v_admin;
        UPDATE "admin_invite" SET "used_at" = CURRENT_TIMESTAMP WHERE "admin_user_id" = v_admin AND "used_at" IS NULL;
    ELSE
        UPDATE "admin_user" SET "disabled_at" = NULL, "failed_sign_ins" = 0, "locked_until" = NULL,
               "updated_at" = CURRENT_TIMESTAMP WHERE "id" = v_admin;
        UPDATE "admin_two_factor" SET "failed_verification_count" = 0, "locked_until" = NULL WHERE "user_id" = v_admin;
    END IF;
    INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
    VALUES (p_actor, CASE WHEN p_disabled THEN 'staff.disable' ELSE 'staff.enable' END, 'user', p_target, '{}'::jsonb);
END $$;

-- Signs a staff member out everywhere, without changing anything else.
CREATE FUNCTION "prompy_admin_revoke_staff_sessions"(p_actor TEXT, p_target TEXT) RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_role TEXT;
    v_admin TEXT;
    v_count INTEGER;
BEGIN
    PERFORM "prompy_admin_check_superadmin"(p_actor);
    SELECT u."role", a."id" INTO v_role, v_admin FROM "user" u
      JOIN "admin_user" a ON a."prompy_user_id" = u."id"
     WHERE u."id" = p_target FOR UPDATE OF u;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'prompy_admin_staff_not_found' USING ERRCODE = 'no_data_found';
    END IF;
    IF 'superadmin' = ANY (string_to_array(replace(coalesce(v_role, ''), ' ', ''), ',')) OR p_target = p_actor THEN
        RAISE EXCEPTION 'prompy_admin_superadmin_fixed' USING ERRCODE = 'insufficient_privilege';
    END IF;
    DELETE FROM "admin_session" WHERE "user_id" = v_admin;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
    VALUES (p_actor, 'staff.revoke_sessions', 'user', p_target, jsonb_build_object('sessions', v_count));
    RETURN v_count;
END $$;

-- "Resets" a login: signs the person out everywhere, clears every lock and the
-- failure counters, ends older invites and stores a new single-use one, so they
-- choose a new password. For a lost password or a login that is locked out.
-- p_token_hash is the SHA-256 of the token the site emails; the token is never stored.
CREATE FUNCTION "prompy_admin_reissue_invite"(p_actor TEXT, p_target TEXT, p_token_hash TEXT, p_expires_at TIMESTAMPTZ)
RETURNS TABLE ("out_user_name" TEXT, "out_user_email" TEXT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_user "user"%ROWTYPE;
    v_admin TEXT;
BEGIN
    PERFORM "prompy_admin_check_superadmin"(p_actor);
    IF p_token_hash !~ '^[0-9a-f]{64}$' OR p_expires_at <= CURRENT_TIMESTAMP
       OR p_expires_at > CURRENT_TIMESTAMP + interval '7 days' THEN
        RAISE EXCEPTION 'prompy_admin_bad_invite' USING ERRCODE = 'invalid_parameter_value';
    END IF;
    SELECT u.* INTO v_user FROM "user" u
      JOIN "admin_user" a ON a."prompy_user_id" = u."id"
     WHERE u."id" = p_target AND a."disabled_at" IS NULL FOR UPDATE OF u;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'prompy_admin_staff_not_found' USING ERRCODE = 'no_data_found';
    END IF;
    SELECT a."id" INTO v_admin FROM "admin_user" a WHERE a."prompy_user_id" = p_target;
    IF 'superadmin' = ANY (string_to_array(replace(coalesce(v_user."role", ''), ' ', ''), ',')) OR p_target = p_actor THEN
        RAISE EXCEPTION 'prompy_admin_superadmin_fixed' USING ERRCODE = 'insufficient_privilege';
    END IF;

    DELETE FROM "admin_session" WHERE "user_id" = v_admin;
    UPDATE "admin_user" SET "failed_sign_ins" = 0, "locked_until" = NULL, "updated_at" = CURRENT_TIMESTAMP WHERE "id" = v_admin;
    UPDATE "admin_two_factor" SET "failed_verification_count" = 0, "locked_until" = NULL WHERE "user_id" = v_admin;
    UPDATE "admin_invite" SET "used_at" = CURRENT_TIMESTAMP WHERE "admin_user_id" = v_admin AND "used_at" IS NULL;
    INSERT INTO "admin_invite" ("id", "admin_user_id", "kind", "token_hash", "expires_at")
    VALUES (uuidv7(), v_admin, 'invite', p_token_hash, p_expires_at);

    INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
    VALUES (p_actor, 'staff.reissue_invite', 'user', p_target, '{}'::jsonb);
    RETURN QUERY SELECT v_user."name", v_user."email";
END $$;

REVOKE EXECUTE ON FUNCTION "prompy_admin_set_login_disabled"(text, text, boolean) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "prompy_admin_revoke_staff_sessions"(text, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "prompy_admin_reissue_invite"(text, text, text, timestamptz) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION
    "prompy_admin_set_login_disabled"(text, text, boolean),
    "prompy_admin_revoke_staff_sessions"(text, text),
    "prompy_admin_reissue_invite"(text, text, text, timestamptz)
TO "prompy_admin_site";
