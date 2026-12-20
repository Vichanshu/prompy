-- Admin website: CSV export of the daily analytics totals (issue #107).
--
-- One function: admins only. It returns the totals of the metrics and days asked for and writes the
-- "analytics.export" audit entry in the same statement. Over the limit it returns one row more than
-- the limit, so the caller can refuse, and writes no entry. Totals hold no keys or account ids.

CREATE FUNCTION "prompy_admin_analytics_export"(
    p_actor TEXT, p_section TEXT, p_from DATE, p_to DATE, p_metrics TEXT[], p_max INTEGER
) RETURNS TABLE ("out_day" TEXT, "out_metric" TEXT, "out_dimension" TEXT, "out_label" TEXT, "out_total" BIGINT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_max INTEGER := greatest(1, least(coalesce(p_max, 5000), 5000));
BEGIN
    PERFORM "prompy_admin_check_admin"(p_actor);
    RETURN QUERY
    WITH picked AS (
        SELECT to_char(d."day", 'YYYY-MM-DD') AS "day", d."metric", d."dimension", d."label", d."total"::bigint AS "total"
          FROM "admin_analytics_daily" d
         WHERE d."day" BETWEEN p_from AND p_to AND d."metric" = ANY(p_metrics)
         ORDER BY 1, 2, 3, 4
         LIMIT v_max + 1
    ), written AS (
        INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
        SELECT p_actor, 'analytics.export', 'analytics', left(p_section, 40),
               jsonb_build_object('rows', (SELECT count(*) FROM picked), 'from', p_from, 'to', p_to)
         WHERE (SELECT count(*) FROM picked) <= v_max
        RETURNING 1
    )
    SELECT x."day", x."metric", x."dimension", x."label", x."total" FROM picked x;
END $$;

REVOKE EXECUTE ON FUNCTION "prompy_admin_analytics_export"(text, text, date, date, text[], integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "prompy_admin_analytics_export"(text, text, date, date, text[], integer) TO "prompy_admin_site";
