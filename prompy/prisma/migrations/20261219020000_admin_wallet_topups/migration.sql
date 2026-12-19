-- Include successful wallet funding in the existing read-only admin views.
-- Top-ups have no purchase, payment attempt row, refund or entitlement.
-- The top-up id identifies its one recorded capture in these read models only.
-- Replacing the views preserves the existing SELECT grants.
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
    'purchase'::text AS "kind"
FROM "purchase_order" o
JOIN "prompt" p ON p."id" = o."prompt_id"
JOIN "prompt_revision" rv ON rv."id" = o."revision_id"
LEFT JOIN "profile" pr ON pr."user_id" = o."buyer_id"
LEFT JOIN "entitlement" e ON e."order_id" = o."id"
UNION ALL
SELECT
    t."id", t."user_id", pr."handle"::text, NULL::uuid, NULL::text, NULL::uuid,
    t."amount_minor", t."currency"::char(3), 'paid'::"order_status", t."provider",
    t."provider_order_id", t."paid_at", t."created_at", NULL::uuid,
    NULL::"entitlement_status", NULL::timestamptz(3), NULL::timestamptz(3),
    NULL::text, 1, NULL::integer, NULL::text, NULL::timestamptz(3), 'topup'::text
FROM "wallet_topup" t
LEFT JOIN "profile" pr ON pr."user_id" = t."user_id"
WHERE t."paid_at" IS NOT NULL;

CREATE OR REPLACE VIEW "admin_payment_log" WITH (security_barrier = true) AS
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
               WHERE rf."payment_id" = pay."id" AND rf."status" = 'processed'), 0)::integer AS "refunded_minor",
    coalesce((SELECT sum(rf."amount_minor") FROM "refund" rf
               WHERE rf."payment_id" = pay."id" AND rf."status" = 'pending'), 0)::integer AS "pending_refund_minor",
    'purchase'::text AS "kind"
FROM "payment" pay
JOIN "purchase_order" o ON o."id" = pay."order_id"
UNION ALL
SELECT
    t."id", t."id", t."user_id", NULL::uuid, t."provider_payment_id",
    'captured'::"payment_status", t."amount_minor", t."currency"::char(3),
    NULL::text, NULL::text, t."paid_at", t."paid_at", 0, 0, 'topup'::text
FROM "wallet_topup" t
WHERE t."paid_at" IS NOT NULL;
