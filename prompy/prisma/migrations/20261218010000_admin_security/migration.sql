-- Admin website: security signals and staff sign-in monitoring (issue #57).
--
-- Adds, for the Security page (admins only):
--
-- 1. admin_staff_sessions: the staff sessions that have not expired, with the person, their
--    highest role, when it started, was last used and expires, and the IP and browser. Never the
--    session token.
-- 2. admin_security_changes: the audit entries about who can do what (bans, unbans, sign-outs,
--    role changes, official marks, staff invites, removals, logins switched off, session revokes,
--    entitlement revokes) with the actor and target names. Never the entry's data.
-- 3. admin_signin_daily: staff sign-in events counted per UTC day and type for the last 31 days.
-- 4. prompy_admin_signin_attention: who needs a look in the last N days (locked out, five or
--    more wrong passwords or codes, or a sign-in from an address not seen for them in the 30 days
--    before). It returns IP addresses, so it is a function that checks the actor is an admin
--    rather than a view.
-- 5. prompy_admin_revoke_staff_sessions now follows the staff hierarchy: an admin may sign a
--    reviewer out everywhere, only the superadmin may do it for an admin, and nobody can do it
--    for the superadmin or themself. It was superadmin-only before.
--
-- No table changes and no new write grant.

CREATE VIEW "admin_staff_sessions" WITH (security_barrier = true) AS
SELECT
    s."id" AS "session_id",
    a."id" AS "admin_user_id",
    a."prompy_user_id",
    a."name",
    CASE
        WHEN 'superadmin' = ANY (string_to_array(replace(coalesce(u."role", ''), ' ', ''), ',')) THEN 'superadmin'
        WHEN 'admin' = ANY (string_to_array(replace(coalesce(u."role", ''), ' ', ''), ',')) THEN 'admin'
        WHEN 'reviewer' = ANY (string_to_array(replace(coalesce(u."role", ''), ' ', ''), ',')) THEN 'reviewer'
        ELSE 'none'
    END AS "role",
    s."created_at",
    s."last_seen_at",
    s."expires_at",
    s."ip_address",
    s."user_agent"
FROM "admin_session" s
JOIN "admin_user" a ON a."id" = s."user_id"
JOIN "user" u ON u."id" = a."prompy_user_id"
WHERE s."expires_at" > CURRENT_TIMESTAMP;

CREATE VIEW "admin_security_changes" WITH (security_barrier = true) AS
SELECT
    l."id" AS "change_id",
    l."created_at",
    l."action",
    l."actor_id",
    coalesce(ap."handle"::text, au."name") AS "actor_name",
    l."target_type",
    l."target_id",
    CASE WHEN l."target_type" = 'user' THEN coalesce(tp."handle"::text, tu."name") END AS "target_name"
FROM "audit_log" l
LEFT JOIN "user" au ON au."id" = l."actor_id"
LEFT JOIN "profile" ap ON ap."user_id" = l."actor_id"
LEFT JOIN "user" tu ON l."target_type" = 'user' AND tu."id" = l."target_id"
LEFT JOIN "profile" tp ON l."target_type" = 'user' AND tp."user_id" = l."target_id"
WHERE l."action" IN (
    'user.ban', 'user.unban', 'user.sign_out', 'user.set_official',
    'staff.invite', 'staff.reissue_invite', 'staff.set_role', 'staff.remove', 'staff.disable', 'staff.enable',
    'staff.revoke_sessions', 'staff.bootstrap', 'entitlement.revoke'
)
  AND l."created_at" >= CURRENT_TIMESTAMP - interval '90 days';

CREATE VIEW "admin_signin_daily" WITH (security_barrier = true) AS
SELECT
    (e."occurred_at" AT TIME ZONE 'UTC')::date AS "day",
    e."event_type",
    count(*)::integer AS "events"
FROM "admin_auth_event" e
WHERE e."occurred_at" >= CURRENT_TIMESTAMP - interval '31 days'
GROUP BY 1, 2;

CREATE FUNCTION "prompy_admin_signin_attention"(p_actor TEXT, p_days INTEGER DEFAULT 7)
RETURNS TABLE ("out_admin_user_id" TEXT, "out_person" TEXT, "out_reason" TEXT, "out_events" INTEGER, "out_last_at" TIMESTAMPTZ, "out_ip" TEXT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_days INTEGER := greatest(1, least(coalesce(p_days, 7), 30));
    v_from TIMESTAMPTZ;
BEGIN
    PERFORM "prompy_admin_check_admin"(p_actor);
    v_from := CURRENT_TIMESTAMP - make_interval(days => v_days);
    RETURN QUERY
    -- A lock that began in the window (the event with this reason is written once, when the lock starts).
    SELECT a."id", a."name", 'locked'::text, count(*)::integer, max(e."occurred_at"), NULL::text
      FROM "admin_auth_event" e JOIN "admin_user" a ON a."id" = e."admin_user_id"
     WHERE e."event_type" = 'locked' AND e."reason" = 'too_many_failures' AND e."occurred_at" >= v_from
     GROUP BY a."id", a."name"
    UNION ALL
    -- Five or more wrong passwords or codes for a real login.
    SELECT a."id", a."name", 'many_failures'::text, count(*)::integer, max(e."occurred_at"), NULL::text
      FROM "admin_auth_event" e JOIN "admin_user" a ON a."id" = e."admin_user_id"
     WHERE e."event_type" IN ('password_failed', 'code_failed') AND e."occurred_at" >= v_from
     GROUP BY a."id", a."name"
    HAVING count(*) >= 5
    UNION ALL
    -- A sign-in from an address this person did not sign in from in the 30 days before the window,
    -- only for someone who did sign in then (a brand new login would otherwise flag everything).
    SELECT a."id", a."name", 'new_ip'::text, count(*)::integer, max(e."occurred_at"), e."ip_address"
      FROM "admin_auth_event" e JOIN "admin_user" a ON a."id" = e."admin_user_id"
     WHERE e."event_type" = 'sign_in' AND e."occurred_at" >= v_from AND e."ip_address" IS NOT NULL AND e."ip_address" <> ''
       AND EXISTS (SELECT 1 FROM "admin_auth_event" p
                    WHERE p."admin_user_id" = a."id" AND p."event_type" = 'sign_in'
                      AND p."occurred_at" < v_from AND p."occurred_at" >= v_from - interval '30 days')
       AND NOT EXISTS (SELECT 1 FROM "admin_auth_event" p
                        WHERE p."admin_user_id" = a."id" AND p."event_type" = 'sign_in' AND p."ip_address" = e."ip_address"
                          AND p."occurred_at" < v_from AND p."occurred_at" >= v_from - interval '30 days')
     GROUP BY a."id", a."name", e."ip_address";
END $$;

-- Signs one staff member out everywhere. Admins may do it for reviewers; only the superadmin may
-- do it for an admin; nobody may for the superadmin or themself.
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

REVOKE EXECUTE ON FUNCTION "prompy_admin_signin_attention"(text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "prompy_admin_signin_attention"(text, integer) TO "prompy_admin_site";
GRANT SELECT ON "admin_staff_sessions", "admin_security_changes", "admin_signin_daily" TO "prompy_admin_site";
