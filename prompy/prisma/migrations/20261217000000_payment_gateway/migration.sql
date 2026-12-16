-- Payment gateway integration (issue #15).
--
-- Makes the commerce tables provider-neutral and adds the rules the payment
-- webhook relies on. Production has no orders or payments yet, so nothing is
-- rewritten; the backfills below only exist so the migration is safe if a row
-- ever does exist.
--
-- 1. Orders and payments carry their gateway, and uniqueness is per gateway,
--    so two gateways can never collide on an id. The old "razorpay" default is
--    dropped: the code always names the provider.
-- 2. An order freezes the platform fee split when it is made (fee + creator
--    earnings = amount). This is a ledger only; no payouts are made.
-- 3. An order that was closed (cancelled or expired) may still become paid, but
--    only with a captured payment for its exact amount and currency: gateways
--    can capture after we close an order, and Prompy does not refund.
-- 4. A payment's identity never changes, it only moves forward
--    (authorized to captured or failed), and captured_at is set exactly when
--    it is captured.
-- 5. Webhook event errors are short codes, and failed events are indexed.

-- ---------------------------------------------------------------------------
-- Provider-neutral orders and payments
-- ---------------------------------------------------------------------------

ALTER TABLE "payment" ADD COLUMN "provider" TEXT;
UPDATE "payment" p SET "provider" = o."provider" FROM "purchase_order" o WHERE o."id" = p."order_id";
ALTER TABLE "payment" ALTER COLUMN "provider" SET NOT NULL;

ALTER TABLE "purchase_order" ALTER COLUMN "provider" DROP DEFAULT;

DROP INDEX "payment_provider_payment_id_key";
DROP INDEX "purchase_order_provider_order_id_key";
CREATE UNIQUE INDEX "payment_provider_provider_payment_id_key" ON "payment"("provider", "provider_payment_id");
CREATE UNIQUE INDEX "purchase_order_provider_provider_order_id_key" ON "purchase_order"("provider", "provider_order_id");

-- ---------------------------------------------------------------------------
-- Fee split frozen on the order
-- ---------------------------------------------------------------------------

ALTER TABLE "purchase_order"
    ADD COLUMN "fee_bps" INTEGER,
    ADD COLUMN "platform_fee_minor" INTEGER,
    ADD COLUMN "creator_earnings_minor" INTEGER;
UPDATE "purchase_order" SET "fee_bps" = 0, "platform_fee_minor" = 0, "creator_earnings_minor" = "amount_minor";
ALTER TABLE "purchase_order"
    ALTER COLUMN "fee_bps" SET NOT NULL,
    ALTER COLUMN "platform_fee_minor" SET NOT NULL,
    ALTER COLUMN "creator_earnings_minor" SET NOT NULL;

ALTER TABLE "purchase_order" ADD CONSTRAINT "purchase_order_fee_split" CHECK (
    "fee_bps" BETWEEN 0 AND 10000
    AND "platform_fee_minor" >= 0
    AND "creator_earnings_minor" >= 0
    AND "platform_fee_minor" + "creator_earnings_minor" = "amount_minor"
);

-- ---------------------------------------------------------------------------
-- Order moves: the fee split is fixed, and a closed order can still be paid
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION "prompy_purchase_order_moves"() RETURNS trigger LANGUAGE plpgsql AS $$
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
       OR NEW."provider" IS DISTINCT FROM OLD."provider"
       OR NEW."fee_bps" IS DISTINCT FROM OLD."fee_bps"
       OR NEW."platform_fee_minor" IS DISTINCT FROM OLD."platform_fee_minor"
       OR NEW."creator_earnings_minor" IS DISTINCT FROM OLD."creator_earnings_minor"
       OR (NEW."buyer_id" IS DISTINCT FROM OLD."buyer_id" AND (
           NEW."buyer_id" IS NOT NULL
           OR EXISTS (SELECT 1 FROM "user" u WHERE u."id" = OLD."buyer_id"))) THEN
        RAISE EXCEPTION 'prompy_order_bad_move: an order''s buyer, prompt, provider, amount and fee are fixed' USING ERRCODE = 'check_violation';
    END IF;

    -- The provider's own order id is set once, after the provider created the order.
    IF OLD."provider_order_id" IS NOT NULL AND NEW."provider_order_id" IS DISTINCT FROM OLD."provider_order_id" THEN
        RAISE EXCEPTION 'prompy_order_bad_move: the provider order id is fixed once set' USING ERRCODE = 'check_violation';
    END IF;

    IF NEW."status" IS DISTINCT FROM OLD."status" AND NOT (
        (OLD."status" = 'created' AND NEW."status" IN ('attempted', 'paid', 'failed', 'cancelled', 'expired'))
        OR (OLD."status" = 'attempted' AND NEW."status" IN ('paid', 'failed', 'cancelled', 'expired'))
        -- A payment can be captured after we closed the order; with no refunds it must still unlock.
        OR (OLD."status" IN ('cancelled', 'expired') AND NEW."status" = 'paid')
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

-- ---------------------------------------------------------------------------
-- Payments: fixed identity, forward-only status
-- ---------------------------------------------------------------------------

ALTER TABLE "payment" ADD CONSTRAINT "payment_captured_at_state" CHECK (
    ("captured_at" IS NOT NULL) = ("status" IN ('captured', 'refunded', 'partially_refunded'))
);

CREATE FUNCTION "prompy_payment_moves"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW."status" NOT IN ('authorized', 'captured', 'failed') THEN
            RAISE EXCEPTION 'prompy_payment_bad_move: a new payment is authorized, captured or failed' USING ERRCODE = 'check_violation';
        END IF;
        IF NOT EXISTS (
            SELECT 1 FROM "purchase_order" o
             WHERE o."id" = NEW."order_id" AND o."provider" = NEW."provider" AND o."currency" = NEW."currency"
        ) THEN
            RAISE EXCEPTION 'prompy_payment_bad_move: a payment must use its order''s provider and currency' USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
    END IF;

    IF NEW."order_id" IS DISTINCT FROM OLD."order_id" OR NEW."provider" IS DISTINCT FROM OLD."provider"
       OR NEW."provider_payment_id" IS DISTINCT FROM OLD."provider_payment_id"
       OR NEW."amount_minor" IS DISTINCT FROM OLD."amount_minor" OR NEW."currency" IS DISTINCT FROM OLD."currency" THEN
        RAISE EXCEPTION 'prompy_payment_bad_move: a payment''s order, provider, id and amount are fixed' USING ERRCODE = 'check_violation';
    END IF;

    IF NEW."status" IS DISTINCT FROM OLD."status" AND NOT (
        (OLD."status" = 'authorized' AND NEW."status" IN ('captured', 'failed'))
        OR (OLD."status" = 'captured' AND NEW."status" IN ('refunded', 'partially_refunded'))
        OR (OLD."status" = 'partially_refunded' AND NEW."status" = 'refunded')
    ) THEN
        RAISE EXCEPTION 'prompy_payment_bad_move: % to % is not allowed', OLD."status", NEW."status" USING ERRCODE = 'check_violation';
    END IF;

    IF OLD."captured_at" IS NOT NULL AND NEW."captured_at" IS DISTINCT FROM OLD."captured_at" THEN
        RAISE EXCEPTION 'prompy_payment_bad_move: captured_at is fixed once set' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER "payment_moves" BEFORE INSERT OR UPDATE ON "payment"
    FOR EACH ROW EXECUTE FUNCTION "prompy_payment_moves"();

-- ---------------------------------------------------------------------------
-- Webhook events
-- ---------------------------------------------------------------------------

-- The error column holds a short code, never a provider message or personal data.
ALTER TABLE "payment_webhook_event" ADD CONSTRAINT "payment_webhook_event_error_length" CHECK (char_length("error") <= 200);
CREATE INDEX "payment_webhook_event_status_received_at_idx" ON "payment_webhook_event"("status", "received_at");
