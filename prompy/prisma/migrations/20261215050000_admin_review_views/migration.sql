-- Read-only views for the admin website's review queue (issue #47).
--
-- Prompt text is NOT in any of these: bodies are read one version at a time
-- through prompy_admin_read_revision_body, which audits every read. The views
-- list their columns by name, use security_barrier, and expose no email, login
-- method or purchase: reviewers see a creator's handle and history only.
-- Nothing here changes a table or a function.

-- One version under review: everything but the prompt text.
CREATE VIEW "admin_review_detail" WITH (security_barrier = true) AS
SELECT
    r."id" AS "revision_id",
    r."prompt_id",
    p."slug",
    r."version",
    r."state",
    (p."published_revision_id" IS NOT NULL) AS "is_update",
    p."published_revision_id" AS "live_revision_id",
    p."status" AS "prompt_status",
    p."type",
    r."title",
    r."summary",
    h."name"::text AS "hub_name",
    coalesce((SELECT string_agg(t."name", ', ' ORDER BY t."name")
                FROM "revision_tag" rt JOIN "tag" t ON t."id" = rt."tag_id"
               WHERE rt."revision_id" = r."id"), '') AS "tags",
    r."language",
    r."intended_use",
    r."requirements",
    r."usage_instructions",
    r."limitations",
    r."attribution",
    r."locked_preview",
    r."best_model",
    r."placeholders",
    r."content_hash",
    p."access" AS "current_access",
    p."price_minor" AS "current_price_minor",
    p."currency" AS "current_currency",
    coalesce(r."proposed_access", p."access") AS "access",
    CASE WHEN r."proposed_access" IS NULL THEN p."price_minor" ELSE r."proposed_price_minor" END AS "price_minor",
    CASE WHEN r."proposed_access" IS NULL THEN p."currency" ELSE r."proposed_currency" END AS "currency",
    (r."proposed_access" IS NOT NULL) AS "price_changes",
    p."owner_id",
    pr."handle"::text AS "owner_handle",
    pr."display_name" AS "owner_display_name",
    (coalesce(u."banned", false) AND (u."ban_expires" IS NULL OR u."ban_expires" > CURRENT_TIMESTAMP)) AS "owner_banned",
    r."submitted_at",
    r."created_at"
FROM "prompt_revision" r
JOIN "prompt" p ON p."id" = r."prompt_id"
LEFT JOIN "hub" h ON h."id" = r."hub_id"
LEFT JOIN "user" u ON u."id" = p."owner_id"
LEFT JOIN "profile" pr ON pr."user_id" = p."owner_id";

-- The model variants of a version (their text is read through the function).
CREATE VIEW "admin_review_variants" WITH (security_barrier = true) AS
SELECT v."revision_id", v."id" AS "variant_id", v."model_name", v."position", v."is_recommended"
FROM "prompt_variant" v;

-- The saved example runs of a version (public by design).
CREATE VIEW "admin_review_examples" WITH (security_barrier = true) AS
SELECT
    e."revision_id", e."id" AS "example_id", e."variant_id", e."position",
    e."sample_input_label", e."sample_input", e."output", e."output_kind",
    e."output_image_url", e."output_url", e."model_name", e."generated_on", e."is_synthetic"
FROM "example" e;

-- Other prompts whose text hashes to the same value as this version: possible copies.
CREATE VIEW "admin_review_duplicates" WITH (security_barrier = true) AS
SELECT
    r."id" AS "revision_id",
    d."id" AS "duplicate_revision_id",
    d."prompt_id" AS "duplicate_prompt_id",
    dp."slug" AS "duplicate_slug",
    d."title" AS "duplicate_title",
    d."version" AS "duplicate_version",
    d."state" AS "duplicate_state",
    dp."status" AS "duplicate_status",
    dpr."handle"::text AS "duplicate_owner_handle"
FROM "prompt_revision" r
JOIN "prompt_revision" d ON d."content_hash" = r."content_hash" AND d."prompt_id" <> r."prompt_id" AND d."id" <> r."id"
JOIN "prompt" dp ON dp."id" = d."prompt_id"
LEFT JOIN "profile" dpr ON dpr."user_id" = dp."owner_id"
WHERE r."content_hash" IS NOT NULL;

-- A creator at a glance, for the review page. No email, login method or purchase.
CREATE VIEW "admin_creator_summary" WITH (security_barrier = true) AS
SELECT
    p."user_id" AS "owner_id",
    p."handle"::text AS "handle",
    p."display_name",
    p."is_official",
    u."created_at" AS "member_since",
    (SELECT count(*) FROM "prompt" x WHERE x."owner_id" = p."user_id" AND x."status" = 'published')::integer AS "published_prompts",
    (SELECT count(*) FROM "prompt" x WHERE x."owner_id" = p."user_id")::integer AS "all_prompts",
    (SELECT count(*) FROM "review_decision" d JOIN "prompt_revision" r ON r."id" = d."revision_id"
       JOIN "prompt" x ON x."id" = r."prompt_id" WHERE x."owner_id" = p."user_id" AND d."decision" = 'approve')::integer AS "approvals",
    (SELECT count(*) FROM "review_decision" d JOIN "prompt_revision" r ON r."id" = d."revision_id"
       JOIN "prompt" x ON x."id" = r."prompt_id" WHERE x."owner_id" = p."user_id" AND d."decision" = 'request_changes')::integer AS "changes_requested",
    (SELECT count(*) FROM "review_decision" d JOIN "prompt_revision" r ON r."id" = d."revision_id"
       JOIN "prompt" x ON x."id" = r."prompt_id" WHERE x."owner_id" = p."user_id" AND d."decision" = 'reject')::integer AS "rejections"
FROM "profile" p
JOIN "user" u ON u."id" = p."user_id";

GRANT SELECT ON
    "admin_review_detail", "admin_review_variants", "admin_review_examples",
    "admin_review_duplicates", "admin_creator_summary"
TO "prompy_admin_site";
