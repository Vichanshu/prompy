-- Review fixes: an expired ban no longer warns, a normal top-up is no longer
-- flagged, and staff see sales paid by buyers whose top-up was later reversed.

CREATE OR REPLACE VIEW "admin_withdrawal_overview" WITH (security_barrier = true) AS
SELECT x."id" AS "withdrawal_id", x."user_id", u."name", p."handle"::text AS "handle", x."amount_minor", x."status",
       x."payout_masked", x."requested_at", x."decided_at", x."decided_by", x."reject_reason", x."paid_at", x."paid_by",
       x."transfer_reference", x."updated_at", (coalesce(u."banned", false) AND (u."ban_expires" IS NULL OR u."ban_expires" > CURRENT_TIMESTAMP)) AS "banned",
       coalesce(w."spend_minor", 0) AS "spend_minor", coalesce(w."earnings_minor", 0) AS "earnings_minor"
FROM "withdrawal" x
LEFT JOIN "user" u ON u."id" = x."user_id"
LEFT JOIN "profile" p ON p."user_id" = x."user_id"
LEFT JOIN "wallet" w ON w."user_id" = x."user_id";

CREATE OR REPLACE VIEW "admin_topup_log" WITH (security_barrier = true) AS
SELECT t."id" AS "topup_id", t."user_id", p."handle"::text AS "handle", t."amount_minor", t."currency", t."provider",
       t."provider_order_id", t."provider_payment_id", t."paid_at", t."dispute_lost_at", t."created_at",
       (SELECT count(*) FROM "audit_log" a WHERE a."target_id" = t."id"::text
          AND (a."action" LIKE 'payment.%'
            OR a."action" IN ('topup.second_payment', 'topup.amount_mismatch', 'topup.dispute_other_payment')))::integer AS "flag_count"
FROM "wallet_topup" t LEFT JOIN "profile" p ON p."user_id" = t."user_id";

-- A sale is paid from the buyer's wallet, so it cannot be disputed itself; the
-- risk is the buyer's top-up being charged back after they spent it.
CREATE VIEW "admin_creator_dispute_flags" WITH (security_barrier = true) AS
SELECT p."owner_id" AS "user_id", count(*)::integer AS "sales",
       sum(o."creator_earnings_minor")::integer AS "earnings_minor", count(DISTINCT o."buyer_id")::integer AS "buyers"
FROM "purchase_order" o JOIN "prompt" p ON p."id" = o."prompt_id"
WHERE o."dispute_lost_at" IS NOT NULL
   OR (o."status" = 'paid' AND o."provider" = 'wallet'
       AND EXISTS (SELECT 1 FROM "wallet_topup" t WHERE t."user_id" = o."buyer_id" AND t."dispute_lost_at" IS NOT NULL))
GROUP BY p."owner_id";

GRANT SELECT ON "admin_creator_dispute_flags" TO "prompy_admin_site";
