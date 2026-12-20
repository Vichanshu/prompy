-- Review fixes for the payment check and the webhook log.

-- When the daily job last asked about a top-up, so ones that keep failing move
-- to the back of the queue instead of blocking newer ones.
ALTER TABLE "wallet_topup" ADD COLUMN "last_checked_at" timestamptz(3);

-- A stored summary names our own order id, which is all a lost dispute carries.
CREATE OR REPLACE VIEW "admin_order_webhooks" WITH (security_barrier = true) AS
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
WHERE jsonb_path_exists(w."payload", '$.orderId ? (@ == $id)', jsonb_build_object('id', o."id"::text))
   OR (o."provider_order_id" IS NOT NULL
        AND jsonb_path_exists(w."payload", '$.** ? (@ == $id)', jsonb_build_object('id', o."provider_order_id")))
   OR EXISTS (SELECT 1 FROM "payment" pay
               WHERE pay."order_id" = o."id"
                 AND jsonb_path_exists(w."payload", '$.** ? (@ == $id)', jsonb_build_object('id', pay."provider_payment_id")));
