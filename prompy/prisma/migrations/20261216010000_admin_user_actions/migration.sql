-- Admin website user actions (issue #46): ban, unban, sign a member out
-- everywhere, and the official-profile flag. Functions only, no table changes.
--
-- Every function checks the actor in SQL (an unbanned admin or superadmin),
-- locks the target's user row, and writes its audit entry in the same
-- transaction. This is the second wall behind the admin site's pipeline.
--
-- Rules, all enforced here:
--   * nobody acts on their own account;
--   * the superadmin account can never be banned or signed out;
--   * a staff account (reviewer or admin) can be banned or signed out only by the superadmin;
--   * a ban needs a reason (at most 500 characters) and, if it ends, an end in the
--     future and within 366 days;
--   * a stale change (banning someone already banned, unbanning someone not
--     banned, setting a flag to the value it has) is refused.
-- Role changes for staff stay on the Staff page (superadmin only); nothing here changes a role.

CREATE FUNCTION "prompy_admin_check_user_target"(p_actor TEXT, p_target TEXT) RETURNS "user"
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
    v_user "user";
    v_roles TEXT[];
BEGIN
    SELECT * INTO v_user FROM "user" WHERE "id" = p_target FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'prompy_admin_not_found' USING ERRCODE = 'no_data_found';
    END IF;
    IF p_target = p_actor THEN
        RAISE EXCEPTION 'prompy_user_self' USING ERRCODE = 'insufficient_privilege';
    END IF;
    v_roles := string_to_array(replace(coalesce(v_user."role", ''), ' ', ''), ',');
    IF 'superadmin' = ANY (v_roles) THEN
        RAISE EXCEPTION 'prompy_user_superadmin_fixed' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF v_roles && ARRAY['reviewer', 'admin'] THEN
        BEGIN
            PERFORM "prompy_admin_check_superadmin"(p_actor);
        EXCEPTION WHEN insufficient_privilege THEN
            RAISE EXCEPTION 'prompy_user_staff_target' USING ERRCODE = 'insufficient_privilege';
        END;
    END IF;
    RETURN v_user;
END $$;

CREATE FUNCTION "prompy_admin_ban_user"(p_actor TEXT, p_target TEXT, p_reason TEXT, p_expires TIMESTAMPTZ) RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_user "user";
    v_reason TEXT := btrim(coalesce(p_reason, ''));
    v_sessions INTEGER;
BEGIN
    PERFORM "prompy_admin_check_admin"(p_actor);
    IF v_reason = '' THEN
        RAISE EXCEPTION 'prompy_user_reason_required' USING ERRCODE = 'check_violation';
    END IF;
    IF char_length(v_reason) > 500 THEN
        RAISE EXCEPTION 'prompy_user_reason_too_long' USING ERRCODE = 'check_violation';
    END IF;
    IF p_expires IS NOT NULL AND (p_expires <= CURRENT_TIMESTAMP OR p_expires > CURRENT_TIMESTAMP + interval '366 days') THEN
        RAISE EXCEPTION 'prompy_user_bad_expiry' USING ERRCODE = 'invalid_parameter_value';
    END IF;
    v_user := "prompy_admin_check_user_target"(p_actor, p_target);
    IF coalesce(v_user."banned", false) AND (v_user."ban_expires" IS NULL OR v_user."ban_expires" > CURRENT_TIMESTAMP) THEN
        RAISE EXCEPTION 'prompy_user_already_banned' USING ERRCODE = 'serialization_failure';
    END IF;

    UPDATE "user" SET "banned" = true, "ban_reason" = v_reason, "ban_expires" = p_expires,
           "updated_at" = CURRENT_TIMESTAMP WHERE "id" = p_target;
    DELETE FROM "session" WHERE "user_id" = p_target;
    GET DIAGNOSTICS v_sessions = ROW_COUNT;
    INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
    VALUES (p_actor, 'user.ban', 'user', p_target,
            jsonb_build_object('reason', v_reason, 'expires', p_expires, 'sessionsEnded', v_sessions));
    RETURN v_sessions;
END $$;

CREATE FUNCTION "prompy_admin_unban_user"(p_actor TEXT, p_target TEXT, p_note TEXT) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_user "user";
    v_note TEXT := nullif(btrim(coalesce(p_note, '')), '');
BEGIN
    PERFORM "prompy_admin_check_admin"(p_actor);
    IF v_note IS NOT NULL AND char_length(v_note) > 500 THEN
        RAISE EXCEPTION 'prompy_user_reason_too_long' USING ERRCODE = 'check_violation';
    END IF;
    v_user := "prompy_admin_check_user_target"(p_actor, p_target);
    IF NOT coalesce(v_user."banned", false) THEN
        RAISE EXCEPTION 'prompy_user_not_banned' USING ERRCODE = 'serialization_failure';
    END IF;

    UPDATE "user" SET "banned" = false, "ban_reason" = NULL, "ban_expires" = NULL,
           "updated_at" = CURRENT_TIMESTAMP WHERE "id" = p_target;
    INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
    VALUES (p_actor, 'user.unban', 'user', p_target,
            jsonb_build_object('note', v_note, 'wasReason', v_user."ban_reason", 'wasExpires', v_user."ban_expires"));
END $$;

CREATE FUNCTION "prompy_admin_sign_out_user"(p_actor TEXT, p_target TEXT, p_reason TEXT) RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_reason TEXT := nullif(btrim(coalesce(p_reason, '')), '');
    v_sessions INTEGER;
BEGIN
    PERFORM "prompy_admin_check_admin"(p_actor);
    IF v_reason IS NOT NULL AND char_length(v_reason) > 500 THEN
        RAISE EXCEPTION 'prompy_user_reason_too_long' USING ERRCODE = 'check_violation';
    END IF;
    PERFORM "prompy_admin_check_user_target"(p_actor, p_target);
    DELETE FROM "session" WHERE "user_id" = p_target;
    GET DIAGNOSTICS v_sessions = ROW_COUNT;
    INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
    VALUES (p_actor, 'user.sign_out', 'user', p_target, jsonb_build_object('reason', v_reason, 'sessionsEnded', v_sessions));
    RETURN v_sessions;
END $$;

CREATE FUNCTION "prompy_admin_set_official"(p_actor TEXT, p_target TEXT, p_official BOOLEAN) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_current BOOLEAN;
BEGIN
    PERFORM "prompy_admin_check_admin"(p_actor);
    IF p_target = p_actor THEN
        RAISE EXCEPTION 'prompy_user_self' USING ERRCODE = 'insufficient_privilege';
    END IF;
    PERFORM 1 FROM "user" WHERE "id" = p_target FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'prompy_admin_not_found' USING ERRCODE = 'no_data_found';
    END IF;
    SELECT "is_official" INTO v_current FROM "profile" WHERE "user_id" = p_target FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'prompy_user_no_profile' USING ERRCODE = 'no_data_found';
    END IF;
    IF v_current = p_official THEN
        RAISE EXCEPTION 'prompy_user_unchanged' USING ERRCODE = 'serialization_failure';
    END IF;
    UPDATE "profile" SET "is_official" = p_official, "updated_at" = CURRENT_TIMESTAMP WHERE "user_id" = p_target;
    INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
    VALUES (p_actor, 'user.set_official', 'user', p_target, jsonb_build_object('official', p_official));
END $$;

REVOKE EXECUTE ON FUNCTION "prompy_admin_check_user_target"(text, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "prompy_admin_ban_user"(text, text, text, timestamptz) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "prompy_admin_unban_user"(text, text, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "prompy_admin_sign_out_user"(text, text, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "prompy_admin_set_official"(text, text, boolean) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION
    "prompy_admin_ban_user"(text, text, text, timestamptz),
    "prompy_admin_unban_user"(text, text, text),
    "prompy_admin_sign_out_user"(text, text, text),
    "prompy_admin_set_official"(text, text, boolean)
TO "prompy_admin_site";
