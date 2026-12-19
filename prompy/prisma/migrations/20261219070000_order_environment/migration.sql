-- Which gateway account an order or top-up belongs to (issue #97): 'sandbox'
-- (test money) or 'live'. The server sets it when the row is created. The
-- default is 'sandbox', so a writer that says nothing can never add revenue;
-- every row that exists today came from the sandbox.

ALTER TABLE "purchase_order" ADD COLUMN "environment" text NOT NULL DEFAULT 'sandbox';
ALTER TABLE "purchase_order" ADD CONSTRAINT "purchase_order_environment" CHECK ("environment" IN ('sandbox', 'live'));
ALTER TABLE "wallet_topup" ADD COLUMN "environment" text NOT NULL DEFAULT 'sandbox';
ALTER TABLE "wallet_topup" ADD CONSTRAINT "wallet_topup_environment" CHECK ("environment" IN ('sandbox', 'live'));

-- Fixed for good once the row exists. Fires for any update that changes it.
CREATE FUNCTION "prompy_environment_fixed"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'prompy_environment_fixed: a payment environment never changes' USING ERRCODE = 'check_violation';
END $$;
REVOKE EXECUTE ON FUNCTION "prompy_environment_fixed"() FROM PUBLIC;
CREATE TRIGGER "purchase_order_environment_fixed" BEFORE UPDATE ON "purchase_order"
    FOR EACH ROW WHEN (NEW."environment" IS DISTINCT FROM OLD."environment") EXECUTE FUNCTION "prompy_environment_fixed"();
CREATE TRIGGER "wallet_topup_environment_fixed" BEFORE UPDATE ON "wallet_topup"
    FOR EACH ROW WHEN (NEW."environment" IS DISTINCT FROM OLD."environment") EXECUTE FUNCTION "prompy_environment_fixed"();

-- The order view gains the column (last, as CREATE OR REPLACE requires).
CREATE OR REPLACE VIEW "admin_order_overview" WITH (security_barrier = true) AS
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
    (SELECT count(*) FROM "payment" pay WHERE pay."order_id" = o."id")::integer AS "payment_count",
    rv."version" AS "revision_version",
    rv."title" AS "prompt_title",
    e."updated_at" AS "entitlement_updated_at",
    o."environment"
FROM "purchase_order" o
JOIN "prompt" p ON p."id" = o."prompt_id"
JOIN "prompt_revision" rv ON rv."id" = o."revision_id"
LEFT JOIN "profile" pr ON pr."user_id" = o."buyer_id"
LEFT JOIN "entitlement" e ON e."order_id" = o."id";

-- A member's paid orders are live ones only. Everything else in this view is unchanged.
CREATE OR REPLACE VIEW "admin_user_overview" WITH (security_barrier = true) AS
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
      WHERE o."buyer_id" = u."id" AND o."status" = 'paid' AND o."environment" = 'live')::integer AS "orders_paid",
    (SELECT count(*) FROM "session" s
      WHERE s."user_id" = u."id" AND s."expires_at" > CURRENT_TIMESTAMP)::integer AS "active_sessions"
FROM "user" u
LEFT JOIN "profile" pr ON pr."user_id" = u."id";
