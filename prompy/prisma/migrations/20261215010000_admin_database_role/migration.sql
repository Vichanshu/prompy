-- Admin website database role (issue #41).
--
-- The separate admin website (prompy_admin/) connects with its own role,
-- prompy_admin_site, never with the owner connection string. The role can read
-- only allow-listed admin views (no secret columns), run a short list of audited
-- SECURITY DEFINER functions, and nothing else. Every grant is listed in
-- docs/admin-database.md and checked by tests/integration/admin-role.test.ts.
--
-- The role is created NOLOGIN. The owner sets LOGIN and a password in the Neon
-- console (runbook in docs/admin-database.md); no password is ever in git.

-- ---------------------------------------------------------------------------
-- The role
-- ---------------------------------------------------------------------------

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'prompy_admin_site') THEN
        CREATE ROLE "prompy_admin_site" NOLOGIN;
    END IF;
END $$;

-- CREATE ROLE gives no superuser, createdb, createrole, replication or
-- bypassrls rights; tests/integration/admin-role.test.ts checks they stay off.
-- LOGIN is left as the owner sets it.

-- A runaway admin query or a forgotten transaction cannot hold the database.
ALTER ROLE "prompy_admin_site" SET statement_timeout = '15s';
ALTER ROLE "prompy_admin_site" SET idle_in_transaction_session_timeout = '30s';
ALTER ROLE "prompy_admin_site" SET lock_timeout = '5s';
ALTER ROLE "prompy_admin_site" SET search_path = public;

-- ---------------------------------------------------------------------------
-- Start from nothing, then grant by name
-- ---------------------------------------------------------------------------

REVOKE ALL ON SCHEMA "public" FROM "prompy_admin_site";
GRANT USAGE ON SCHEMA "public" TO "prompy_admin_site";
REVOKE ALL ON ALL TABLES IN SCHEMA "public" FROM "prompy_admin_site";
REVOKE ALL ON ALL SEQUENCES IN SCHEMA "public" FROM "prompy_admin_site";
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA "public" FROM "prompy_admin_site";

-- prompy_search_refresh rebuilds search rows from a prompt's public fields. Only
-- triggers (running as the app's owner) call it, so it needs no PUBLIC EXECUTE.
-- Left open it would let this role write search rows directly.
REVOKE EXECUTE ON FUNCTION "prompy_search_refresh"(uuid) FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- Admin views. Views run with their owner's rights, so the role needs SELECT on
-- the view only, never on the tables behind it. Each lists its columns by name,
-- so a column added to a table later is not exposed by accident.
-- security_barrier keeps a caller's filter from running before the view's own.
-- ---------------------------------------------------------------------------

-- One row per user: identity, role, ban state and counts. No password, no
-- tokens. The user's email is shown to admins on the site, never to reviewers.
CREATE VIEW "admin_user_overview" WITH (security_barrier = true) AS
SELECT
    u."id" AS "user_id",
    u."name",
    u."email",
    u."email_verified",
    coalesce(u."role", 'user') AS "role",
    coalesce(u."banned", false) AS "banned",
    u."ban_reason",
    u."ban_expires",
    (coalesce(u."banned", false)
        AND (u."ban_expires" IS NULL OR u."ban_expires" > CURRENT_TIMESTAMP)) AS "is_banned_now",
    u."created_at",
    pr."handle"::text AS "handle",
    pr."display_name",
    coalesce(pr."is_official", false) AS "is_official",
    coalesce(pr."follower_count", 0) AS "follower_count",
    coalesce(pr."following_count", 0) AS "following_count",
    (SELECT count(*) FROM "prompt" p WHERE p."owner_id" = u."id")::integer AS "prompts_total",
    (SELECT count(*) FROM "prompt" p
      WHERE p."owner_id" = u."id" AND p."status" = 'published')::integer AS "prompts_published",
    (SELECT count(*) FROM "star" s WHERE s."user_id" = u."id")::integer AS "stars_given",
    (SELECT count(*) FROM "purchase_order" o
      WHERE o."buyer_id" = u."id" AND o."status" = 'paid')::integer AS "orders_paid",
    (SELECT count(*) FROM "session" s
      WHERE s."user_id" = u."id" AND s."expires_at" > CURRENT_TIMESTAMP)::integer AS "active_sessions"
FROM "user" u
LEFT JOIN "profile" pr ON pr."user_id" = u."id";

-- How each user signs in: provider, when it was linked, and whether a password
-- is set. Never the password hash, access or refresh tokens, or the provider's
-- own account id.
CREATE VIEW "admin_user_login_methods" WITH (security_barrier = true) AS
SELECT
    a."user_id",
    a."provider_id",
    a."created_at" AS "linked_at",
    (a."password" IS NOT NULL AND a."password" <> '') AS "has_password"
FROM "account" a;

-- A user's sessions without the session token.
CREATE VIEW "admin_user_sessions" WITH (security_barrier = true) AS
SELECT
    s."id" AS "session_id",
    s."user_id",
    s."created_at",
    s."updated_at",
    s."expires_at",
    (s."expires_at" > CURRENT_TIMESTAMP) AS "is_active",
    s."ip_address",
    s."user_agent",
    s."impersonated_by"
FROM "session" s;

-- Every prompt with its owner, state and the newest version's state. No prompt
-- text: bodies are read through prompy_admin_read_revision_body below.
CREATE VIEW "admin_prompt_overview" WITH (security_barrier = true) AS
SELECT
    p."id" AS "prompt_id",
    p."slug",
    p."owner_id",
    pr."handle"::text AS "owner_handle",
    p."type",
    p."visibility",
    p."status",
    p."access",
    p."price_minor",
    p."currency",
    p."star_count",
    p."is_seed",
    p."published_at",
    p."archived_at",
    p."archived_by_staff",
    p."archive_reason",
    p."created_at",
    p."updated_at",
    p."published_revision_id",
    lr."id" AS "latest_revision_id",
    lr."version" AS "latest_version",
    lr."state" AS "latest_state",
    coalesce(pub."title", lr."title") AS "title",
    h."name" AS "hub_name"
FROM "prompt" p
LEFT JOIN "profile" pr ON pr."user_id" = p."owner_id"
LEFT JOIN "prompt_revision" pub ON pub."id" = p."published_revision_id"
LEFT JOIN LATERAL (
    SELECT r."id", r."version", r."state", r."title", r."hub_id"
      FROM "prompt_revision" r
     WHERE r."prompt_id" = p."id"
     ORDER BY r."version" DESC
     LIMIT 1
) lr ON TRUE
LEFT JOIN "hub" h ON h."id" = coalesce(pub."hub_id", lr."hub_id");

-- ---------------------------------------------------------------------------
-- Commerce views (read-only; the payment log). The raw tables, above all the
-- webhook payloads, stay closed. Commerce is not connected yet (issue #15), so
-- these return no rows until it is.
-- ---------------------------------------------------------------------------

CREATE VIEW "admin_order_overview" WITH (security_barrier = true) AS
SELECT
    o."id" AS "order_id",
    o."buyer_id",
    pr."handle"::text AS "buyer_handle",
    o."prompt_id",
    p."slug" AS "prompt_slug",
    o."revision_id",
    o."amount_minor",
    o."currency",
    o."status",
    o."provider",
    o."provider_order_id",
    o."paid_at",
    o."created_at",
    e."id" AS "entitlement_id",
    e."status" AS "entitlement_status",
    e."granted_at",
    e."revoked_at",
    e."revoke_reason",
    (SELECT count(*) FROM "payment" pay WHERE pay."order_id" = o."id")::integer AS "payment_count"
FROM "purchase_order" o
JOIN "prompt" p ON p."id" = o."prompt_id"
LEFT JOIN "profile" pr ON pr."user_id" = o."buyer_id"
LEFT JOIN "entitlement" e ON e."order_id" = o."id";

-- Each payment attempt with how much of it has been refunded.
CREATE VIEW "admin_payment_log" WITH (security_barrier = true) AS
SELECT
    pay."id" AS "payment_id",
    pay."order_id",
    o."buyer_id",
    o."prompt_id",
    pay."provider_payment_id",
    pay."status",
    pay."amount_minor",
    pay."currency",
    pay."method",
    pay."error_code",
    pay."captured_at",
    pay."created_at",
    coalesce((SELECT sum(rf."amount_minor") FROM "refund" rf
               WHERE rf."payment_id" = pay."id" AND rf."status" <> 'failed'), 0)::integer AS "refunded_minor"
FROM "payment" pay
JOIN "purchase_order" o ON o."id" = pay."order_id";

CREATE VIEW "admin_refund_log" WITH (security_barrier = true) AS
SELECT
    rf."id" AS "refund_id",
    rf."payment_id",
    pay."order_id",
    rf."provider_refund_id",
    rf."amount_minor",
    rf."status",
    rf."reason",
    rf."created_at"
FROM "refund" rf
JOIN "payment" pay ON pay."id" = rf."payment_id";

-- Webhook events as a summary: type, ids, status, short error. Never the raw
-- payload, which holds the customer's and the provider's details.
CREATE VIEW "admin_webhook_log" WITH (security_barrier = true) AS
SELECT
    w."id" AS "event_row_id",
    w."provider",
    w."event_id",
    w."event_type",
    w."status",
    left(w."error", 200) AS "error",
    w."received_at",
    w."processed_at"
FROM "payment_webhook_event" w;

-- ---------------------------------------------------------------------------
-- Reading prompt text. The body tables stay closed to the role; this function
-- is the only way in. It checks that the actor is active staff and writes the
-- audit entry in the same transaction, so every read is on record.
-- ---------------------------------------------------------------------------

-- Staff means an existing, unbanned user whose role includes admin or reviewer.
CREATE FUNCTION "prompy_admin_check_staff"(p_actor TEXT) RETURNS void
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM "user" u
         WHERE u."id" = p_actor
           AND string_to_array(replace(coalesce(u."role", ''), ' ', ''), ',') && ARRAY['admin', 'reviewer']
           AND NOT (coalesce(u."banned", false)
                    AND (u."ban_expires" IS NULL OR u."ban_expires" > CURRENT_TIMESTAMP))
    ) THEN
        RAISE EXCEPTION 'prompy_admin_not_staff' USING ERRCODE = 'insufficient_privilege';
    END IF;
END $$;

-- The main prompt text of a version, then the text of each model variant.
CREATE FUNCTION "prompy_admin_read_revision_body"(p_revision UUID, p_actor TEXT)
RETURNS TABLE ("kind" TEXT, "variant_id" UUID, "model_name" TEXT, "body" TEXT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_prompt_id UUID;
BEGIN
    PERFORM "prompy_admin_check_staff"(p_actor);
    SELECT r."prompt_id" INTO v_prompt_id FROM "prompt_revision" r WHERE r."id" = p_revision;
    IF v_prompt_id IS NULL THEN
        RAISE EXCEPTION 'prompy_admin_not_found' USING ERRCODE = 'no_data_found';
    END IF;

    INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
    VALUES (p_actor, 'revision.body_view', 'prompt_revision', p_revision::text,
            jsonb_build_object('promptId', v_prompt_id));

    RETURN QUERY
    SELECT 'main'::text, NULL::uuid, NULL::text, b."body"
      FROM "prompt_revision_body" b
     WHERE b."revision_id" = p_revision
    UNION ALL
    SELECT 'variant'::text, v."id", v."model_name", vb."body"
      FROM "prompt_variant" v
      JOIN "prompt_variant_body" vb ON vb."variant_id" = v."id"
     WHERE v."revision_id" = p_revision;
END $$;

REVOKE EXECUTE ON FUNCTION "prompy_admin_check_staff"(text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "prompy_admin_read_revision_body"(uuid, text) FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- Grants: the complete list. Keep docs/admin-database.md in step.
-- ---------------------------------------------------------------------------

-- Views made here.
GRANT SELECT ON
    "admin_user_overview",
    "admin_user_login_methods",
    "admin_user_sessions",
    "admin_prompt_overview",
    "admin_order_overview",
    "admin_payment_log",
    "admin_refund_log",
    "admin_webhook_log"
TO "prompy_admin_site";

-- Views made by earlier issues (docs/review-admin.md, docs/search.md).
GRANT SELECT ON
    "review_queue",
    "review_history",
    "search_index_status",
    "search_embedding_jobs",
    "search_embedding_log"
TO "prompy_admin_site";

-- Taxonomy is public data. Writes go through functions added with the hubs and
-- tags screens (issue #49), not through table grants.
GRANT SELECT ON "hub", "tag" TO "prompy_admin_site";

-- Audited functions that already exist.
GRANT EXECUTE ON FUNCTION
    "prompy_review_approve"(uuid, text, text),
    "prompy_review_request_changes"(uuid, text, text, text),
    "prompy_review_reject"(uuid, text, text, text),
    "prompy_moderation_archive"(uuid, text, text),
    "prompy_moderation_restore"(uuid, text),
    "prompy_search_admin_reindex"(uuid[], boolean),
    "prompy_search_admin_retry_failed"(),
    "prompy_admin_read_revision_body"(uuid, text)
TO "prompy_admin_site";
