-- Admin website: orders, entitlements and purchase history (issue #55).
--
-- Reads come from views the admin role already has (admin_order_overview,
-- admin_payment_log, admin_refund_log). This migration adds:
--
-- 1. Three columns at the end of admin_order_overview (the bought version's number and title,
--    and the entitlement's version) so the order page can name what was bought and bind a
--    revoke to the page the admin saw.
-- 2. admin_order_webhooks: the webhook events that mention an order, by type, status and time
--    only. An event belongs to an order when the order's or one of its payments' provider id
--    appears in the stored payload as a whole value. The payload itself is never exposed.
-- 3. prompy_admin_revoke_entitlement: the only way staff change an entitlement. Admins only,
--    chargeback, fraud or staff as the reason, refuses an entitlement that is already revoked
--    or changed since the page was opened (prompy_entitlement_stale), refuses revoking your own
--    access, and writes the audit entry with ids and the reason only. There is no function to
--    grant: access still comes only from a verified paid order. Prompy issues no refunds.
--
-- No table changes and no new write grant: the admin role still cannot write purchase_order,
-- payment, refund, entitlement or payment_webhook_event.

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
    e."updated_at" AS "entitlement_updated_at"
FROM "purchase_order" o
JOIN "prompt" p ON p."id" = o."prompt_id"
JOIN "prompt_revision" rv ON rv."id" = o."revision_id"
LEFT JOIN "profile" pr ON pr."user_id" = o."buyer_id"
LEFT JOIN "entitlement" e ON e."order_id" = o."id";

CREATE VIEW "admin_order_webhooks" WITH (security_barrier = true) AS
SELECT
    o."id" AS "order_id",
    w."id" AS "event_row_id",
    w."provider",
    w."event_type",
    w."status"::text AS "status",
    left(w."error", 200) AS "error",
    w."received_at",
    w."processed_at"
FROM "purchase_order" o
JOIN "payment_webhook_event" w ON w."provider" = o."provider"
WHERE (o."provider_order_id" IS NOT NULL
        AND jsonb_path_exists(w."payload", '$.** ? (@ == $id)', jsonb_build_object('id', o."provider_order_id")))
   OR EXISTS (SELECT 1 FROM "payment" pay
               WHERE pay."order_id" = o."id"
                 AND jsonb_path_exists(w."payload", '$.** ? (@ == $id)', jsonb_build_object('id', pay."provider_payment_id")));

CREATE FUNCTION "prompy_admin_revoke_entitlement"(p_actor TEXT, p_entitlement UUID, p_reason TEXT, p_expected TIMESTAMPTZ)
RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    e "entitlement";
BEGIN
    PERFORM "prompy_admin_check_admin"(p_actor);
    IF p_reason IS NULL OR p_reason NOT IN ('chargeback', 'fraud', 'staff') THEN
        RAISE EXCEPTION 'prompy_entitlement_reason' USING ERRCODE = 'check_violation';
    END IF;
    SELECT * INTO e FROM "entitlement" WHERE "id" = p_entitlement FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'prompy_entitlement_not_found' USING ERRCODE = 'no_data_found';
    END IF;
    IF e."status" <> 'active' OR p_expected IS NULL OR e."updated_at" IS DISTINCT FROM p_expected THEN
        RAISE EXCEPTION 'prompy_entitlement_stale' USING ERRCODE = 'serialization_failure';
    END IF;
    IF e."buyer_id" = p_actor THEN
        RAISE EXCEPTION 'prompy_entitlement_self' USING ERRCODE = 'insufficient_privilege';
    END IF;

    UPDATE "entitlement"
       SET "status" = 'revoked', "revoked_at" = CURRENT_TIMESTAMP, "revoke_reason" = p_reason, "updated_at" = CURRENT_TIMESTAMP
     WHERE "id" = e."id";
    INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
    VALUES (p_actor, 'entitlement.revoke', 'entitlement', e."id"::text,
            jsonb_build_object('orderId', e."order_id", 'promptId', e."prompt_id", 'buyerId', e."buyer_id", 'reason', p_reason));
    RETURN e."order_id";
END $$;

REVOKE EXECUTE ON FUNCTION "prompy_admin_revoke_entitlement"(text, uuid, text, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "prompy_admin_revoke_entitlement"(text, uuid, text, timestamptz) TO "prompy_admin_site";
GRANT SELECT ON "admin_order_webhooks" TO "prompy_admin_site";
