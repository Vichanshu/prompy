-- Issue #57 review fix (CodeRabbit on PR 84). Applied after 20261218010000_admin_security.
--
-- prompy_admin_revoke_staff_sessions found its target through the admin login row alone. A person
-- removed from the staff keeps that row (their role becomes 'user'), so a revoke that raced with
-- the removal still succeeded and audited targetRole 'reviewer' for an ordinary member. The target
-- must now hold a reviewer or admin role at that moment, read under the same row lock. The rest of
-- the rules are unchanged: the actor must be an unbanned admin or superadmin, nobody signs out the
-- superadmin or themself, and only the superadmin signs out an admin.
--
-- Same signature, so the existing privileges stay (the admin role may run it, PUBLIC may not).
CREATE OR REPLACE FUNCTION "prompy_admin_revoke_staff_sessions"(p_actor TEXT, p_target TEXT) RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_actor_roles TEXT[];
    v_actor_super BOOLEAN;
    v_roles TEXT[];
    v_admin TEXT;
    v_count INTEGER;
BEGIN
    SELECT string_to_array(replace(coalesce(u."role", ''), ' ', ''), ',') INTO v_actor_roles
      FROM "user" u
     WHERE u."id" = p_actor
       AND NOT (coalesce(u."banned", false) AND (u."ban_expires" IS NULL OR u."ban_expires" > CURRENT_TIMESTAMP));
    IF v_actor_roles IS NULL OR NOT (v_actor_roles && ARRAY['admin', 'superadmin']) THEN
        RAISE EXCEPTION 'prompy_admin_not_admin' USING ERRCODE = 'insufficient_privilege';
    END IF;
    v_actor_super := 'superadmin' = ANY (v_actor_roles);

    SELECT string_to_array(replace(coalesce(u."role", ''), ' ', ''), ','), a."id" INTO v_roles, v_admin
      FROM "user" u JOIN "admin_user" a ON a."prompy_user_id" = u."id"
     WHERE u."id" = p_target FOR UPDATE OF u;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'prompy_admin_staff_not_found' USING ERRCODE = 'no_data_found';
    END IF;
    IF 'superadmin' = ANY (v_roles) OR p_target = p_actor THEN
        RAISE EXCEPTION 'prompy_admin_superadmin_fixed' USING ERRCODE = 'insufficient_privilege';
    END IF;
    -- A login row alone is not staff: the person must still be a reviewer or an admin.
    IF NOT (v_roles && ARRAY['reviewer', 'admin']) THEN
        RAISE EXCEPTION 'prompy_admin_staff_not_found' USING ERRCODE = 'no_data_found';
    END IF;
    IF 'admin' = ANY (v_roles) AND NOT v_actor_super THEN
        RAISE EXCEPTION 'prompy_admin_not_superadmin' USING ERRCODE = 'insufficient_privilege';
    END IF;

    DELETE FROM "admin_session" WHERE "user_id" = v_admin;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
    VALUES (p_actor, 'staff.revoke_sessions', 'user', p_target,
            jsonb_build_object('sessions', v_count, 'targetRole', CASE WHEN 'admin' = ANY (v_roles) THEN 'admin' ELSE 'reviewer' END));
    RETURN v_count;
END $$;
