-- Paid prompt access control (issue #14).
--
-- Access to paid prompt text comes only from an active entitlement, and an
-- entitlement only from a paid order (trigger entitlement_from_paid_order,
-- init migration). This migration makes "paid" itself trustworthy and keeps
-- entitlements one-way:
--
-- 1. An order moves only along the payment lifecycle, and becomes paid only
--    when a captured payment for its exact amount and currency is recorded.
-- 2. Once an order exists its buyer, prompt, version, amount and currency are
--    fixed (the buyer may only be cleared when that account is deleted).
-- 3. An entitlement only moves from active to revoked, with a reason
--    (chargeback, fraud or staff; Prompy does not issue refunds), and never
--    back. Buying again after a revocation needs a new order.
--
-- Staff read prompt text only through prompy_admin_read_revision_body
-- (issue #41, migration 20261215010000_admin_database_role), not here.
--
-- Nothing is dropped or rewritten; production has no orders yet.

-- ---------------------------------------------------------------------------
-- Entitlement: updated_at and a consistent revoked state
-- ---------------------------------------------------------------------------

ALTER TABLE "entitlement" ADD COLUMN "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
-- Prisma sets it on every write (@updatedAt); like the other tables, no default.
ALTER TABLE "entitlement" ALTER COLUMN "updated_at" DROP DEFAULT;

ALTER TABLE "entitlement" ADD CONSTRAINT "entitlement_revoked_state" CHECK (
    ("status" = 'active' AND "revoked_at" IS NULL AND "revoke_reason" IS NULL)
    OR ("status" = 'revoked' AND "revoked_at" IS NOT NULL AND "revoke_reason" IS NOT NULL
        AND "revoke_reason" IN ('chargeback', 'fraud', 'staff'))
);

-- Active is the only starting state, revoked is final, and the row's links never change.
CREATE FUNCTION "prompy_entitlement_moves"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW."status" <> 'active' THEN
            RAISE EXCEPTION 'prompy_entitlement_bad_move: a new entitlement must be active' USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
    END IF;
    IF NEW."buyer_id" IS DISTINCT FROM OLD."buyer_id" OR NEW."prompt_id" IS DISTINCT FROM OLD."prompt_id"
       OR NEW."revision_id" IS DISTINCT FROM OLD."revision_id" OR NEW."order_id" IS DISTINCT FROM OLD."order_id"
       OR NEW."granted_at" IS DISTINCT FROM OLD."granted_at" THEN
        RAISE EXCEPTION 'prompy_entitlement_bad_move: an entitlement''s links are fixed' USING ERRCODE = 'check_violation';
    END IF;
    IF OLD."status" = 'revoked' AND (
        NEW."status" <> 'revoked' OR NEW."revoked_at" IS DISTINCT FROM OLD."revoked_at"
        OR NEW."revoke_reason" IS DISTINCT FROM OLD."revoke_reason"
    ) THEN
        RAISE EXCEPTION 'prompy_entitlement_bad_move: a revoked entitlement stays revoked' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER "entitlement_moves" BEFORE INSERT OR UPDATE ON "entitlement"
    FOR EACH ROW EXECUTE FUNCTION "prompy_entitlement_moves"();

-- ---------------------------------------------------------------------------
-- Purchase order: payment lifecycle and verified "paid"
-- ---------------------------------------------------------------------------

ALTER TABLE "purchase_order" ADD CONSTRAINT "purchase_order_paid_at_state" CHECK (
    ("status" = 'paid') = ("paid_at" IS NOT NULL)
);

CREATE FUNCTION "prompy_purchase_order_moves"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW."status" <> 'created' THEN
            RAISE EXCEPTION 'prompy_order_bad_move: a new order starts as created' USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
    END IF;

    -- The buyer may only be cleared once their account is gone (ON DELETE SET NULL).
    IF NEW."prompt_id" IS DISTINCT FROM OLD."prompt_id" OR NEW."revision_id" IS DISTINCT FROM OLD."revision_id"
       OR NEW."amount_minor" IS DISTINCT FROM OLD."amount_minor" OR NEW."currency" IS DISTINCT FROM OLD."currency"
       OR (NEW."buyer_id" IS DISTINCT FROM OLD."buyer_id" AND (
           NEW."buyer_id" IS NOT NULL
           OR EXISTS (SELECT 1 FROM "user" u WHERE u."id" = OLD."buyer_id"))) THEN
        RAISE EXCEPTION 'prompy_order_bad_move: an order''s buyer, prompt and amount are fixed' USING ERRCODE = 'check_violation';
    END IF;

    IF NEW."status" IS DISTINCT FROM OLD."status" AND NOT (
        (OLD."status" = 'created' AND NEW."status" IN ('attempted', 'paid', 'failed', 'cancelled', 'expired'))
        OR (OLD."status" = 'attempted' AND NEW."status" IN ('paid', 'failed', 'cancelled', 'expired'))
    ) THEN
        RAISE EXCEPTION 'prompy_order_bad_move: % to % is not allowed', OLD."status", NEW."status" USING ERRCODE = 'check_violation';
    END IF;

    IF NEW."status" = 'paid' AND OLD."status" <> 'paid' AND NOT EXISTS (
        SELECT 1 FROM "payment" p
         WHERE p."order_id" = NEW."id" AND p."status" = 'captured'
           AND p."amount_minor" = NEW."amount_minor" AND p."currency" = NEW."currency"
    ) THEN
        RAISE EXCEPTION 'prompy_order_unverified: an order is paid only with a captured payment for its amount' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."status" = 'paid' AND NEW."paid_at" IS DISTINCT FROM OLD."paid_at" AND OLD."status" = 'paid' THEN
        RAISE EXCEPTION 'prompy_order_bad_move: paid_at is fixed once paid' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER "purchase_order_moves" BEFORE INSERT OR UPDATE ON "purchase_order"
    FOR EACH ROW EXECUTE FUNCTION "prompy_purchase_order_moves"();
