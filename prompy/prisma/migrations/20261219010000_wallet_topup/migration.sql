-- Wallet top-ups (issue #86). A top-up is money paid through the gateway that
-- becomes `spend` balance once, when the provider confirms it.

CREATE TABLE "wallet_topup" (
  "id"                  uuid           NOT NULL DEFAULT gen_random_uuid(),
  "user_id"             text,
  "amount_minor"        integer        NOT NULL,
  "currency"            text           NOT NULL DEFAULT 'INR',
  "provider"            text           NOT NULL,
  "provider_order_id"   text,
  "provider_payment_id" text,
  "paid_at"             timestamptz(3),
  "dispute_lost_at"     timestamptz(3),
  "created_at"          timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "wallet_topup_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "wallet_topup_user_fkey" FOREIGN KEY ("user_id") REFERENCES "user" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "wallet_topup_amount" CHECK ("amount_minor" > 0 AND "amount_minor" <= 100000000),
  CONSTRAINT "wallet_topup_currency" CHECK ("currency" = 'INR'),
  CONSTRAINT "wallet_topup_paid" CHECK (("paid_at" IS NULL) = ("provider_payment_id" IS NULL))
);

CREATE UNIQUE INDEX "wallet_topup_provider_payment_key" ON "wallet_topup" ("provider", "provider_payment_id");
CREATE INDEX "wallet_topup_user_idx" ON "wallet_topup" ("user_id", "created_at" DESC);

-- What was asked for never changes, and a payment, once recorded, stays.
CREATE FUNCTION "wallet_topup_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."paid_at" IS NOT NULL THEN
      RAISE EXCEPTION 'prompy_wallet_topup: a new top-up is unpaid';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."amount_minor" <> OLD."amount_minor" OR NEW."currency" <> OLD."currency" OR NEW."provider" <> OLD."provider"
     OR (NEW."user_id" IS NOT NULL AND NEW."user_id" IS DISTINCT FROM OLD."user_id")
     OR (OLD."paid_at" IS NOT NULL AND (NEW."paid_at" IS DISTINCT FROM OLD."paid_at"
         OR NEW."provider_payment_id" IS DISTINCT FROM OLD."provider_payment_id")) THEN
    RAISE EXCEPTION 'prompy_wallet_topup: that field is fixed';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER "wallet_topup_guard" BEFORE INSERT OR UPDATE ON "wallet_topup"
  FOR EACH ROW EXECUTE FUNCTION "wallet_topup_guard"();
