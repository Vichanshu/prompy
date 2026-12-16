-- Admin website search operations (issue #50). One read-only view and one audited
-- function; no table changes. The status, job and log views and the re-index and
-- retry wrappers already exist (issues #9 and #41).

-- Today's embedding budget use, always one row. It exposes only the token count for
-- the current UTC day and when that day started, never other rate-limit keys.
-- The cap (7M estimated tokens) lives in the app's code, so the admin site carries
-- its own copy, compared with the app's file by a unit test.
CREATE VIEW "admin_search_budget" WITH (security_barrier = true) AS
SELECT
    coalesce((SELECT CASE WHEN l."window_start" = date_bin(make_interval(secs => 86400), CURRENT_TIMESTAMP, TIMESTAMPTZ 'epoch')
                          THEN l."count" ELSE 0 END
                FROM "api_rate_limit" l WHERE l."key" = 'search:embed-tokens'), 0)::bigint AS "estimated_used",
    date_bin(make_interval(secs => 86400), CURRENT_TIMESTAMP, TIMESTAMPTZ 'epoch') AS "window_start";

-- Records that an admin ran the queue now, with counts only. The run itself happens in
-- the main app; this writes the audit entry. The role cannot write audit_log directly,
-- and this takes integers and a flag only, so it cannot be used to write free text.
CREATE FUNCTION "prompy_admin_search_log_run"(
    p_actor TEXT, p_claimed integer, p_done integer, p_retried integer, p_failed integer, p_budget_reached boolean
) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    PERFORM "prompy_admin_check_admin"(p_actor);
    INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
    VALUES (p_actor, 'search.run_now', 'search_index', 'all',
            jsonb_build_object('claimed', greatest(0, least(p_claimed, 100000)), 'done', greatest(0, least(p_done, 100000)),
                               'retried', greatest(0, least(p_retried, 100000)), 'failed', greatest(0, least(p_failed, 100000)),
                               'budgetReached', coalesce(p_budget_reached, false)));
END $$;

REVOKE EXECUTE ON FUNCTION "prompy_admin_search_log_run"(text, integer, integer, integer, integer, boolean) FROM PUBLIC;
GRANT SELECT ON "admin_search_budget" TO "prompy_admin_site";
GRANT EXECUTE ON FUNCTION "prompy_admin_search_log_run"(text, integer, integer, integer, integer, boolean) TO "prompy_admin_site";
