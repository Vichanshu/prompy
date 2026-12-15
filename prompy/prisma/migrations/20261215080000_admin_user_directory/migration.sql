-- Admin website user directory and user page (issue #45).
-- Read-only views with named columns, plus one function that records that an
-- admin opened a user's page (it shows an email, IP addresses and purchases).
-- The user list, login methods, sessions, prompts and orders come from views
-- the role already has (admin_user_overview, admin_user_login_methods,
-- admin_user_sessions, admin_prompt_overview, admin_order_overview).
-- No table changes. Never a password, token, session token or provider account id.

-- Who follows whom, by public handle and name (no email).
CREATE VIEW "admin_user_follows" WITH (security_barrier = true) AS
SELECT
    f."follower_id",
    f."followee_id",
    f."created_at",
    fp."handle"::text AS "follower_handle",
    fp."display_name" AS "follower_name",
    ep."handle"::text AS "followee_handle",
    ep."display_name" AS "followee_name"
FROM "follow" f
LEFT JOIN "profile" fp ON fp."user_id" = f."follower_id"
LEFT JOIN "profile" ep ON ep."user_id" = f."followee_id";

-- Counts for the user page: reports the person filed and reports about their prompts.
CREATE VIEW "admin_user_activity" WITH (security_barrier = true) AS
SELECT
    u."id" AS "user_id",
    (SELECT count(*) FROM "report" r WHERE r."reporter_id" = u."id")::integer AS "reports_filed",
    (SELECT count(*) FROM "report" r JOIN "prompt" p ON p."id" = r."prompt_id" WHERE p."owner_id" = u."id")::integer AS "reports_against",
    (SELECT count(*) FROM "entitlement" e WHERE e."buyer_id" = u."id" AND e."status" = 'active')::integer AS "active_entitlements"
FROM "user" u;

-- Records that an admin opened a user's page. Admins only (checked here).
CREATE FUNCTION "prompy_admin_audit_user_view"(p_actor TEXT, p_user TEXT) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    PERFORM "prompy_admin_check_admin"(p_actor);
    IF NOT EXISTS (SELECT 1 FROM "user" WHERE "id" = p_user) THEN
        RAISE EXCEPTION 'prompy_admin_not_found' USING ERRCODE = 'no_data_found';
    END IF;
    INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
    VALUES (p_actor, 'user.view', 'user', p_user, '{}'::jsonb);
END $$;

REVOKE EXECUTE ON FUNCTION "prompy_admin_audit_user_view"(text, text) FROM PUBLIC;
GRANT SELECT ON "admin_user_follows", "admin_user_activity" TO "prompy_admin_site";
GRANT EXECUTE ON FUNCTION "prompy_admin_audit_user_view"(text, text) TO "prompy_admin_site";
