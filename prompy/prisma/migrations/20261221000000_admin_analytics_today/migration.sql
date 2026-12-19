-- Admin website: today's numbers so far (issue #105). The daily totals cover finished days only.
--
-- One row of counts for the current UTC day. No key, account, page, prompt or other row data.
-- One read-only view. No table changes and no write grant.

CREATE VIEW "admin_analytics_today" WITH (security_barrier = true) AS
SELECT
    (count(*) FILTER (WHERE e."name" = 'page_view'))::integer AS "page_views",
    (count(DISTINCT e."visitor_key") FILTER (WHERE e."name" = 'page_view'))::integer AS "visitors",
    (count(*) FILTER (WHERE e."name" = 'sign_in'))::integer AS "sign_ins",
    (count(*) FILTER (WHERE e."name" = 'search_performed'))::integer AS "searches",
    (count(*) FILTER (WHERE e."name" = 'prompt_copied' AND NOT e."is_own"))::integer AS "prompt_copies"
FROM "analytics_event" e
WHERE e."day" = (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date;

GRANT SELECT ON "admin_analytics_today" TO "prompy_admin_site";
