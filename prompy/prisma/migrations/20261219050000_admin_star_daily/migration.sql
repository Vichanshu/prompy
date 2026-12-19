-- Admin website: stars per prompt and UTC day, for the Analytics page (issue #98).
--
-- admin_star_daily counts the stars that exist now by the UTC day they were added. It never says
-- who starred what. Stars given by staff accounts are left out. A removed star deletes its row, so
-- it is missing from every past day too; the page says so.
--
-- One read-only view. No table changes and no write grant.

CREATE VIEW "admin_star_daily" WITH (security_barrier = true) AS
SELECT
    s."prompt_id",
    (s."created_at" AT TIME ZONE 'UTC')::date AS "day",
    count(*)::integer AS "stars"
FROM "star" s
JOIN "user" u ON u."id" = s."user_id"
WHERE NOT (string_to_array(replace(coalesce(u."role", ''), ' ', ''), ',') && ARRAY['reviewer', 'admin', 'superadmin'])
GROUP BY 1, 2;

GRANT SELECT ON "admin_star_daily" TO "prompy_admin_site";
