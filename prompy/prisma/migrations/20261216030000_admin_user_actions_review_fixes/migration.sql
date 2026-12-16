-- Review fixes for the admin member actions (issue #46, migration 20261216010000).
--
-- 1. Banning or signing out a staff account now also ends that person's admin
--    website sessions, explicitly. The existing trigger fires only when a user's
--    role, banned flag or email CHANGES, so a sign-out (nothing changes) and a new
--    ban over an expired one (banned stays true) left an unused admin-site session
--    alive that worked again once the ban lapsed.
-- 2. Unbanning is bound to the ban the admin was shown. A ban has a "version"
--    (a hash of its reason and end), and the new wrapper refuses, under the
--    target's row lock, when another admin replaced the ban since the page loaded.
--    The admin role may run the bound wrapper and no longer the unbound function.

CREATE OR REPLACE FUNCTION "prompy_admin_ban_user"(p_actor TEXT, p_target TEXT, p_reason TEXT, p_expires TIMESTAMPTZ) RETURNS INTEGER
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
    -- Explicit: a new ban over an expired one does not change "banned", so the trigger would not fire.
    DELETE FROM "admin_session"
     WHERE "user_id" IN (SELECT a."id" FROM "admin_user" a WHERE a."prompy_user_id" = p_target);
    INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
    VALUES (p_actor, 'user.ban', 'user', p_target,
            jsonb_build_object('reason', v_reason, 'expires', p_expires, 'sessionsEnded', v_sessions));
    RETURN v_sessions;
END $$;

CREATE OR REPLACE FUNCTION "prompy_admin_sign_out_user"(p_actor TEXT, p_target TEXT, p_reason TEXT) RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_reason TEXT := nullif(btrim(coalesce(p_reason, '')), '');
    v_sessions INTEGER;
    v_admin_sessions INTEGER;
BEGIN
    PERFORM "prompy_admin_check_admin"(p_actor);
    IF v_reason IS NOT NULL AND char_length(v_reason) > 500 THEN
        RAISE EXCEPTION 'prompy_user_reason_too_long' USING ERRCODE = 'check_violation';
    END IF;
    PERFORM "prompy_admin_check_user_target"(p_actor, p_target);
    DELETE FROM "session" WHERE "user_id" = p_target;
    GET DIAGNOSTICS v_sessions = ROW_COUNT;
    -- A staff account is signed out of the admin website too (only the superadmin can reach one).
    DELETE FROM "admin_session"
     WHERE "user_id" IN (SELECT a."id" FROM "admin_user" a WHERE a."prompy_user_id" = p_target);
    GET DIAGNOSTICS v_admin_sessions = ROW_COUNT;
    INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
    VALUES (p_actor, 'user.sign_out', 'user', p_target,
            jsonb_build_object('reason', v_reason, 'sessionsEnded', v_sessions, 'adminSessionsEnded', v_admin_sessions));
    RETURN v_sessions;
END $$;

-- The "version" of a person's current ban, or NULL when they have none. Changes when a
-- ban is replaced (new reason or end). Admins only.
CREATE FUNCTION "prompy_admin_ban_version"(p_actor TEXT, p_target TEXT) RETURNS TEXT
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_user "user";
BEGIN
    PERFORM "prompy_admin_check_admin"(p_actor);
    SELECT * INTO v_user FROM "user" WHERE "id" = p_target;
    IF NOT FOUND OR NOT coalesce(v_user."banned", false) THEN
        RETURN NULL;
    END IF;
    RETURN md5(coalesce(v_user."ban_reason", '') || '|' || coalesce(extract(epoch FROM v_user."ban_expires")::text, 'never'));
END $$;

-- Unban only the ban the admin was shown. Locks the target, compares, then runs the
-- same audited unban (which re-checks the actor and every rule).
CREATE FUNCTION "prompy_admin_unban_bound"(p_actor TEXT, p_target TEXT, p_note TEXT, p_expected TEXT) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_user "user";
BEGIN
    PERFORM "prompy_admin_check_admin"(p_actor);
    SELECT * INTO v_user FROM "user" WHERE "id" = p_target FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'prompy_admin_not_found' USING ERRCODE = 'no_data_found';
    END IF;
    IF NOT coalesce(v_user."banned", false) THEN
        RAISE EXCEPTION 'prompy_user_not_banned' USING ERRCODE = 'serialization_failure';
    END IF;
    IF p_expected IS DISTINCT FROM md5(coalesce(v_user."ban_reason", '') || '|' || coalesce(extract(epoch FROM v_user."ban_expires")::text, 'never')) THEN
        RAISE EXCEPTION 'prompy_user_ban_changed' USING ERRCODE = 'serialization_failure';
    END IF;
    PERFORM "prompy_admin_unban_user"(p_actor, p_target, p_note);
END $$;

REVOKE EXECUTE ON FUNCTION "prompy_admin_ban_version"(text, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "prompy_admin_unban_bound"(text, text, text, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "prompy_admin_unban_user"(text, text, text) FROM "prompy_admin_site";
GRANT EXECUTE ON FUNCTION
    "prompy_admin_ban_version"(text, text),
    "prompy_admin_unban_bound"(text, text, text, text)
TO "prompy_admin_site";
