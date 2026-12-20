-- Issue #85: the wallet ledger. Two balances per user: `spend` (money topped
-- up, never withdrawable) and `earnings` (from sales, withdrawable). Balances
-- change only through an append-only ledger entry; the database keeps them.

CREATE TYPE "WalletBucket" AS ENUM ('spend', 'earnings');
CREATE TYPE "WalletEntryKind" AS ENUM ('topup', 'purchase', 'sale', 'chargeback', 'withdrawal_hold', 'withdrawal_release', 'adjustment');

CREATE TABLE "wallet" (
    "id" UUID NOT NULL,
    "user_id" TEXT,
    "spend_minor" INTEGER NOT NULL DEFAULT 0,
    "earnings_minor" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "wallet_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "wallet_user_id_key" ON "wallet"("user_id");
ALTER TABLE "wallet" ADD CONSTRAINT "wallet_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "wallet_entry" (
    "id" UUID NOT NULL,
    "wallet_id" UUID NOT NULL,
    "bucket" "WalletBucket" NOT NULL,
    "kind" "WalletEntryKind" NOT NULL,
    "amount_minor" INTEGER NOT NULL,
    "balance_after_minor" INTEGER NOT NULL DEFAULT 0,
    "reference" TEXT NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "wallet_entry_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "wallet_entry_idempotency_key_key" ON "wallet_entry"("idempotency_key");
CREATE INDEX "wallet_entry_wallet_id_created_at_idx" ON "wallet_entry"("wallet_id", "created_at" DESC);
ALTER TABLE "wallet_entry" ADD CONSTRAINT "wallet_entry_wallet_id_fkey" FOREIGN KEY ("wallet_id") REFERENCES "wallet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Which balance each kind may move, and in which direction.
ALTER TABLE "wallet_entry" ADD CONSTRAINT "wallet_entry_shape" CHECK (
    "amount_minor" <> 0
    AND length("reference") BETWEEN 1 AND 200
    AND length("idempotency_key") BETWEEN 1 AND 200
    AND CASE "kind"
        WHEN 'topup' THEN "bucket" = 'spend' AND "amount_minor" > 0
        WHEN 'purchase' THEN "amount_minor" < 0
        WHEN 'sale' THEN "bucket" = 'earnings' AND "amount_minor" > 0
        WHEN 'chargeback' THEN "amount_minor" < 0
        WHEN 'withdrawal_hold' THEN "bucket" = 'earnings' AND "amount_minor" < 0
        WHEN 'withdrawal_release' THEN "bucket" = 'earnings' AND "amount_minor" > 0
        ELSE true
    END
);

-- A wallet starts empty, and its balances move only from the ledger trigger.
CREATE FUNCTION "prompy_wallet_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW."spend_minor" <> 0 OR NEW."earnings_minor" <> 0 THEN
            RAISE EXCEPTION 'prompy_wallet_balance: a new wallet is empty' USING ERRCODE = 'check_violation';
        END IF;
    ELSIF (NEW."spend_minor" IS DISTINCT FROM OLD."spend_minor" OR NEW."earnings_minor" IS DISTINCT FROM OLD."earnings_minor")
          AND pg_trigger_depth() < 2 THEN
        RAISE EXCEPTION 'prompy_wallet_balance: balances change only through a ledger entry' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER "wallet_guard" BEFORE INSERT OR UPDATE ON "wallet" FOR EACH ROW EXECUTE FUNCTION "prompy_wallet_guard"();

-- Applying an entry moves the balance in the same statement. Only a chargeback
-- (money the gateway took back) may leave a balance below zero.
CREATE FUNCTION "prompy_wallet_entry_apply"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE after_minor INTEGER;
BEGIN
    IF NEW."bucket" = 'spend' THEN
        UPDATE "wallet" SET "spend_minor" = "spend_minor" + NEW."amount_minor" WHERE "id" = NEW."wallet_id" RETURNING "spend_minor" INTO after_minor;
    ELSE
        UPDATE "wallet" SET "earnings_minor" = "earnings_minor" + NEW."amount_minor" WHERE "id" = NEW."wallet_id" RETURNING "earnings_minor" INTO after_minor;
    END IF;
    IF after_minor IS NULL THEN
        RAISE EXCEPTION 'prompy_wallet_balance: no such wallet' USING ERRCODE = 'foreign_key_violation';
    END IF;
    IF after_minor < 0 AND NEW."amount_minor" < 0 AND NEW."kind" <> 'chargeback' THEN
        RAISE EXCEPTION 'prompy_wallet_funds: not enough balance' USING ERRCODE = 'check_violation';
    END IF;
    NEW."balance_after_minor" := after_minor;
    RETURN NEW;
END $$;
CREATE TRIGGER "wallet_entry_apply" BEFORE INSERT ON "wallet_entry" FOR EACH ROW EXECUTE FUNCTION "prompy_wallet_entry_apply"();

CREATE FUNCTION "prompy_wallet_entry_fixed"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'prompy_wallet_entry_fixed: ledger entries are never changed or deleted' USING ERRCODE = 'check_violation';
END $$;
CREATE TRIGGER "wallet_entry_fixed" BEFORE UPDATE OR DELETE ON "wallet_entry" FOR EACH ROW EXECUTE FUNCTION "prompy_wallet_entry_fixed"();
