-- Admin website audit viewer (issue #44).
--
-- The admin role still cannot read "audit_log" or the view below. It reads the
-- log only through the functions here, which check who is asking IN SQL: an
-- admin or superadmin sees everything, a reviewer sees only their own entries,
-- anyone else sees nothing. So a bug in a page cannot widen what a reviewer sees.
-- Nothing here changes a table.

-- The log joined to the actor's public name. Owner-only (no grant to the role).
-- No email: staff are shown by handle and name.
CREATE VIEW "admin_audit_log" WITH (security_barrier = true) AS
SELECT
    a."id",
    a."created_at",
    a."actor_id",
    p."handle"::text AS "actor_handle",
    u."name" AS "actor_name",
    a."action",
    a."target_type",
    a."target_id",
    a."data"
FROM "audit_log" a
LEFT JOIN "user" u ON u."id" = a."actor_id"
LEFT JOIN "profile" p ON p."user_id" = a."actor_id";

-- A page of the log, newest first, by (created_at, id) cursor. Reviewers are
-- forced to their own entries whatever filter they pass.
CREATE FUNCTION "prompy_admin_audit_page"(
    p_actor TEXT, p_actor_filter TEXT, p_action TEXT, p_target_type TEXT, p_target_id TEXT,
    p_from TIMESTAMPTZ, p_to TIMESTAMPTZ, p_after_at TIMESTAMPTZ, p_after_id BIGINT, p_limit INTEGER
) RETURNS TABLE (
    "out_id" BIGINT, "out_created_at" TIMESTAMPTZ, "out_actor_id" TEXT, "out_actor_handle" TEXT, "out_actor_name" TEXT,
    "out_action" TEXT, "out_target_type" TEXT, "out_target_id" TEXT, "out_data" JSONB
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_all BOOLEAN;
BEGIN
    PERFORM "prompy_admin_check_staff"(p_actor);
    v_all := EXISTS (
        SELECT 1 FROM "user" u WHERE u."id" = p_actor
           AND string_to_array(replace(coalesce(u."role", ''), ' ', ''), ',') && ARRAY['admin', 'superadmin']);
    RETURN QUERY
    SELECT l."id", l."created_at", l."actor_id", l."actor_handle", l."actor_name", l."action", l."target_type", l."target_id", l."data"
      FROM "admin_audit_log" l
     WHERE (CASE WHEN v_all THEN (p_actor_filter IS NULL OR l."actor_id" = p_actor_filter OR l."actor_handle" = p_actor_filter)
                 ELSE l."actor_id" = p_actor END)
       AND (p_action IS NULL OR l."action" = p_action)
       AND (p_target_type IS NULL OR l."target_type" = p_target_type)
       AND (p_target_id IS NULL OR l."target_id" = p_target_id)
       AND (p_from IS NULL OR l."created_at" >= p_from)
       AND (p_to IS NULL OR l."created_at" < p_to)
       AND (p_after_at IS NULL OR (l."created_at", l."id") < (p_after_at, coalesce(p_after_id, 9223372036854775807)))
     ORDER BY l."created_at" DESC, l."id" DESC
     LIMIT greatest(1, least(coalesce(p_limit, 51), 101));
END $$;

-- The action names that exist, for the filter list (a reviewer's are their own).
CREATE FUNCTION "prompy_admin_audit_actions"(p_actor TEXT) RETURNS TABLE ("out_action" TEXT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_all BOOLEAN;
BEGIN
    PERFORM "prompy_admin_check_staff"(p_actor);
    v_all := EXISTS (
        SELECT 1 FROM "user" u WHERE u."id" = p_actor
           AND string_to_array(replace(coalesce(u."role", ''), ' ', ''), ',') && ARRAY['admin', 'superadmin']);
    RETURN QUERY
    SELECT DISTINCT a."action" FROM "audit_log" a WHERE v_all OR a."actor_id" = p_actor ORDER BY 1;
END $$;

-- Staff sign-in activity, admins only. An address that was typed appears only as
-- the first characters of its hash.
CREATE FUNCTION "prompy_admin_auth_events_page"(
    p_actor TEXT, p_event_type TEXT, p_person TEXT, p_from TIMESTAMPTZ, p_to TIMESTAMPTZ,
    p_after_at TIMESTAMPTZ, p_after_id UUID, p_limit INTEGER
) RETURNS TABLE (
    "out_id" UUID, "out_occurred_at" TIMESTAMPTZ, "out_event_type" TEXT, "out_person" TEXT, "out_reason" TEXT,
    "out_ip_address" TEXT, "out_user_agent" TEXT, "out_identifier" TEXT
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    PERFORM "prompy_admin_check_admin"(p_actor);
    RETURN QUERY
    SELECT e."id", e."occurred_at", e."event_type", u."name", e."reason", e."ip_address", e."user_agent", left(e."identifier_hash", 10)
      FROM "admin_auth_event" e
      LEFT JOIN "admin_user" u ON u."id" = e."admin_user_id"
     WHERE (p_event_type IS NULL OR e."event_type" = p_event_type)
       AND (p_person IS NULL OR e."admin_user_id" = p_person OR u."email" = lower(p_person))
       AND (p_from IS NULL OR e."occurred_at" >= p_from)
       AND (p_to IS NULL OR e."occurred_at" < p_to)
       AND (p_after_at IS NULL OR (e."occurred_at", e."id") < (p_after_at, coalesce(p_after_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)))
     ORDER BY e."occurred_at" DESC, e."id" DESC
     LIMIT greatest(1, least(coalesce(p_limit, 51), 101));
END $$;

-- The filtered log for a CSV, admins only. It writes the "audit.export" entry in
-- the same statement that selects the rows, so no export leaves unrecorded. At most
-- p_max rows (never above 5,000); the data column is cut to 300 characters, which
-- keeps the file small.
CREATE FUNCTION "prompy_admin_audit_export"(
    p_actor TEXT, p_actor_filter TEXT, p_action TEXT, p_target_type TEXT, p_target_id TEXT,
    p_from TIMESTAMPTZ, p_to TIMESTAMPTZ, p_max INTEGER
) RETURNS TABLE (
    "out_created_at" TIMESTAMPTZ, "out_actor_handle" TEXT, "out_actor_name" TEXT, "out_action" TEXT,
    "out_target_type" TEXT, "out_target_id" TEXT, "out_data" TEXT
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_max INTEGER := greatest(1, least(coalesce(p_max, 5000), 5000));
BEGIN
    PERFORM "prompy_admin_check_admin"(p_actor);
    RETURN QUERY
    WITH picked AS (
        SELECT l."created_at", l."actor_handle", l."actor_name", l."action", l."target_type", l."target_id", left(l."data"::text, 300) AS "data"
          FROM "admin_audit_log" l
         WHERE (p_actor_filter IS NULL OR l."actor_id" = p_actor_filter OR l."actor_handle" = p_actor_filter)
           AND (p_action IS NULL OR l."action" = p_action)
           AND (p_target_type IS NULL OR l."target_type" = p_target_type)
           AND (p_target_id IS NULL OR l."target_id" = p_target_id)
           AND (p_from IS NULL OR l."created_at" >= p_from)
           AND (p_to IS NULL OR l."created_at" < p_to)
         ORDER BY l."created_at" DESC, l."id" DESC
         LIMIT v_max
    ), written AS (
        INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
        SELECT p_actor, 'audit.export', 'audit_log', 'export',
               jsonb_build_object('rows', (SELECT count(*) FROM picked), 'max', v_max,
                                  'actor', p_actor_filter, 'action', p_action, 'targetType', p_target_type,
                                  'targetId', p_target_id, 'from', p_from, 'to', p_to)
        RETURNING 1
    )
    SELECT x."created_at", x."actor_handle", x."actor_name", x."action", x."target_type", x."target_id", x."data" FROM picked x;
END $$;

REVOKE EXECUTE ON FUNCTION "prompy_admin_audit_page"(text, text, text, text, text, timestamptz, timestamptz, timestamptz, bigint, integer) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "prompy_admin_audit_actions"(text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "prompy_admin_auth_events_page"(text, text, text, timestamptz, timestamptz, timestamptz, uuid, integer) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "prompy_admin_audit_export"(text, text, text, text, text, timestamptz, timestamptz, integer) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION
    "prompy_admin_audit_page"(text, text, text, text, text, timestamptz, timestamptz, timestamptz, bigint, integer),
    "prompy_admin_audit_actions"(text),
    "prompy_admin_auth_events_page"(text, text, text, timestamptz, timestamptz, timestamptz, uuid, integer),
    "prompy_admin_audit_export"(text, text, text, text, text, timestamptz, timestamptz, integer)
TO "prompy_admin_site";
