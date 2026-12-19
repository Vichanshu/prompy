-- Withdrawals (issues #90 and #93). A creator asks for earned money, the amount
-- is held at once by a ledger entry, and staff pay it by hand. Staff act only
-- through the functions below; each checks the actor, refuses their own request
-- and stale pages, and writes the audit log in the same transaction.

-- Set only when saved details are replaced; withdrawals wait after that.
ALTER TABLE "payout_detail" ADD COLUMN "replaced_at" timestamptz(3);

CREATE TABLE "withdrawal" (
  "id"                 uuid           NOT NULL DEFAULT gen_random_uuid(),
  "user_id"            text,
  "amount_minor"       integer        NOT NULL,
  "status"             text           NOT NULL DEFAULT 'requested',
  -- The payout details as they were when the request was made.
  "payout_sealed"      text           NOT NULL,
  "payout_masked"      text           NOT NULL,
  "requested_at"       timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "decided_at"         timestamptz(3),
  "decided_by"         text,
  "reject_reason"      text,
  "paid_at"            timestamptz(3),
  "paid_by"            text,
  "transfer_reference" text,
  "updated_at"         timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "withdrawal_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "withdrawal_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "withdrawal_amount" CHECK ("amount_minor" > 0),
  CONSTRAINT "withdrawal_status" CHECK ("status" IN ('requested', 'approved', 'paid', 'rejected')),
  CONSTRAINT "withdrawal_paid" CHECK (("status" = 'paid') = ("paid_at" IS NOT NULL AND "transfer_reference" IS NOT NULL)),
  CONSTRAINT "withdrawal_rejected" CHECK (("status" = 'rejected') = ("reject_reason" IS NOT NULL))
);
CREATE INDEX "withdrawal_status_idx" ON "withdrawal" ("status", "requested_at" DESC);
CREATE INDEX "withdrawal_user_idx" ON "withdrawal" ("user_id", "requested_at" DESC);
-- One open request per creator, and a bank reference is used once.
CREATE UNIQUE INDEX "withdrawal_open_key" ON "withdrawal" ("user_id") WHERE "status" IN ('requested', 'approved');
CREATE UNIQUE INDEX "withdrawal_reference_key" ON "withdrawal" (lower("transfer_reference"));

CREATE FUNCTION "prompy_withdrawal_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'requested' THEN
      RAISE EXCEPTION 'prompy_withdrawal_state' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."amount_minor" <> OLD."amount_minor" OR NEW."payout_sealed" <> OLD."payout_sealed"
     OR NEW."payout_masked" <> OLD."payout_masked" OR NEW."requested_at" <> OLD."requested_at"
     OR (NEW."user_id" IS NOT NULL AND NEW."user_id" IS DISTINCT FROM OLD."user_id") THEN
    RAISE EXCEPTION 'prompy_withdrawal_fixed' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."status" IS DISTINCT FROM OLD."status"
     AND NOT ((OLD."status" = 'requested' AND NEW."status" IN ('approved', 'rejected'))
           OR (OLD."status" = 'approved' AND NEW."status" IN ('paid', 'rejected'))) THEN
    RAISE EXCEPTION 'prompy_withdrawal_state' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD."status" IN ('paid', 'rejected') AND NEW."user_id" IS NOT NULL THEN
    RAISE EXCEPTION 'prompy_withdrawal_state' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "withdrawal_guard" BEFORE INSERT OR UPDATE ON "withdrawal"
  FOR EACH ROW EXECUTE FUNCTION "prompy_withdrawal_guard"();

-- Locks the request for one staff action.
CREATE FUNCTION "prompy_admin_lock_withdrawal"(p_actor text, p_id uuid, p_expected timestamptz)
RETURNS "withdrawal"
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE w "withdrawal";
BEGIN
  PERFORM "prompy_admin_check_admin"(p_actor);
  SELECT * INTO w FROM "withdrawal" WHERE "id" = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'prompy_withdrawal_not_found' USING ERRCODE = 'no_data_found';
  END IF;
  IF w."user_id" = p_actor THEN
    RAISE EXCEPTION 'prompy_withdrawal_self' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_expected IS NULL OR w."updated_at" IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'prompy_withdrawal_stale' USING ERRCODE = 'serialization_failure';
  END IF;
  RETURN w;
END $$;

CREATE FUNCTION "prompy_admin_approve_withdrawal"(p_actor text, p_id uuid, p_expected timestamptz)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE w "withdrawal";
BEGIN
  w := "prompy_admin_lock_withdrawal"(p_actor, p_id, p_expected);
  IF w."status" <> 'requested' THEN
    RAISE EXCEPTION 'prompy_withdrawal_state' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE "withdrawal" SET "status" = 'approved', "decided_at" = CURRENT_TIMESTAMP, "decided_by" = p_actor,
         "updated_at" = CURRENT_TIMESTAMP WHERE "id" = w."id";
  INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
  VALUES (p_actor, 'withdrawal.approve', 'withdrawal', w."id"::text,
          jsonb_build_object('userId', w."user_id", 'amountMinor', w."amount_minor"));
  RETURN w."id";
END $$;

CREATE FUNCTION "prompy_admin_reject_withdrawal"(p_actor text, p_id uuid, p_reason text, p_expected timestamptz)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  w "withdrawal";
  v_wallet uuid;
  v_reason text := btrim(coalesce(p_reason, ''));
BEGIN
  w := "prompy_admin_lock_withdrawal"(p_actor, p_id, p_expected);
  IF w."status" NOT IN ('requested', 'approved') THEN
    RAISE EXCEPTION 'prompy_withdrawal_state' USING ERRCODE = 'check_violation';
  END IF;
  IF char_length(v_reason) < 3 OR char_length(v_reason) > 500 THEN
    RAISE EXCEPTION 'prompy_withdrawal_reason' USING ERRCODE = 'check_violation';
  END IF;
  -- The held amount goes back in the same transaction.
  SELECT "id" INTO v_wallet FROM "wallet" WHERE "user_id" = w."user_id" FOR UPDATE;
  IF v_wallet IS NOT NULL THEN
    INSERT INTO "wallet_entry" ("id", "wallet_id", "bucket", "kind", "amount_minor", "reference", "idempotency_key")
    VALUES (uuidv7(), v_wallet, 'earnings', 'withdrawal_release', w."amount_minor", w."id"::text, 'withdrawal-release:' || w."id"::text);
  END IF;
  UPDATE "withdrawal" SET "status" = 'rejected', "reject_reason" = v_reason, "decided_at" = CURRENT_TIMESTAMP,
         "decided_by" = p_actor, "updated_at" = CURRENT_TIMESTAMP WHERE "id" = w."id";
  INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
  VALUES (p_actor, 'withdrawal.reject', 'withdrawal', w."id"::text,
          jsonb_build_object('userId', w."user_id", 'amountMinor', w."amount_minor"));
  RETURN w."id";
END $$;

CREATE FUNCTION "prompy_admin_pay_withdrawal"(p_actor text, p_id uuid, p_reference text, p_expected timestamptz)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  w "withdrawal";
  v_reference text := btrim(coalesce(p_reference, ''));
BEGIN
  w := "prompy_admin_lock_withdrawal"(p_actor, p_id, p_expected);
  IF w."status" <> 'approved' THEN
    RAISE EXCEPTION 'prompy_withdrawal_state' USING ERRCODE = 'check_violation';
  END IF;
  IF v_reference !~ '^[A-Za-z0-9._/-]{6,64}$' THEN
    RAISE EXCEPTION 'prompy_withdrawal_reference' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "wallet_entry" WHERE "idempotency_key" = 'withdrawal-hold:' || w."id"::text AND "amount_minor" = -w."amount_minor") THEN
    RAISE EXCEPTION 'prompy_withdrawal_state' USING ERRCODE = 'check_violation';
  END IF;
  BEGIN
    UPDATE "withdrawal" SET "status" = 'paid', "paid_at" = CURRENT_TIMESTAMP, "paid_by" = p_actor,
           "transfer_reference" = v_reference, "updated_at" = CURRENT_TIMESTAMP WHERE "id" = w."id";
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'prompy_withdrawal_reference_used' USING ERRCODE = 'unique_violation';
  END;
  INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
  VALUES (p_actor, 'withdrawal.pay', 'withdrawal', w."id"::text,
          jsonb_build_object('userId', w."user_id", 'amountMinor', w."amount_minor", 'reference', v_reference));
  RETURN w."id";
END $$;

-- The sealed details, for the admin server to decrypt. Every call is logged.
CREATE FUNCTION "prompy_admin_reveal_payout"(p_actor text, p_id uuid)
RETURNS TABLE ("owner_id" text, "sealed" text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE w "withdrawal";
BEGIN
  PERFORM "prompy_admin_check_admin"(p_actor);
  SELECT * INTO w FROM "withdrawal" WHERE "id" = p_id;
  IF NOT FOUND OR w."user_id" IS NULL THEN
    RAISE EXCEPTION 'prompy_withdrawal_not_found' USING ERRCODE = 'no_data_found';
  END IF;
  IF w."user_id" = p_actor THEN
    RAISE EXCEPTION 'prompy_withdrawal_self' USING ERRCODE = 'insufficient_privilege';
  END IF;
  INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
  VALUES (p_actor, 'withdrawal.reveal', 'withdrawal', w."id"::text, jsonb_build_object('userId', w."user_id"));
  RETURN QUERY SELECT w."user_id", w."payout_sealed";
END $$;

CREATE VIEW "admin_withdrawal_overview" WITH (security_barrier = true) AS
SELECT x."id" AS "withdrawal_id", x."user_id", u."name", p."handle"::text AS "handle", x."amount_minor", x."status",
       x."payout_masked", x."requested_at", x."decided_at", x."decided_by", x."reject_reason", x."paid_at", x."paid_by",
       x."transfer_reference", x."updated_at", coalesce(u."banned", false) AS "banned",
       coalesce(w."spend_minor", 0) AS "spend_minor", coalesce(w."earnings_minor", 0) AS "earnings_minor"
FROM "withdrawal" x
LEFT JOIN "user" u ON u."id" = x."user_id"
LEFT JOIN "profile" p ON p."user_id" = x."user_id"
LEFT JOIN "wallet" w ON w."user_id" = x."user_id";

CREATE VIEW "admin_wallet_overview" WITH (security_barrier = true) AS
SELECT w."user_id", w."spend_minor", w."earnings_minor", w."created_at" FROM "wallet" w;

CREATE VIEW "admin_wallet_entries" WITH (security_barrier = true) AS
SELECT w."user_id", e."id" AS "entry_id", e."bucket"::text AS "bucket", e."kind"::text AS "kind", e."amount_minor",
       e."balance_after_minor", e."reference", e."created_at"
FROM "wallet_entry" e JOIN "wallet" w ON w."id" = e."wallet_id";

CREATE VIEW "admin_topup_log" WITH (security_barrier = true) AS
SELECT t."id" AS "topup_id", t."user_id", p."handle"::text AS "handle", t."amount_minor", t."currency", t."provider",
       t."provider_order_id", t."provider_payment_id", t."paid_at", t."dispute_lost_at", t."created_at",
       (SELECT count(*) FROM "audit_log" a WHERE a."target_id" = t."id"::text
          AND (a."action" LIKE 'payment.%' OR a."action" LIKE 'topup.%'))::integer AS "flag_count"
FROM "wallet_topup" t LEFT JOIN "profile" p ON p."user_id" = t."user_id";

-- What the paid-listing limit counts (issue #88).
CREATE VIEW "admin_creator_eligibility" WITH (security_barrier = true) AS
SELECT u."id" AS "user_id",
       (SELECT count(*) FROM "star" s JOIN "prompt" p ON p."id" = s."prompt_id"
         WHERE p."owner_id" = u."id" AND p."status" = 'published' AND p."visibility" = 'public' AND s."user_id" <> u."id")::integer AS "stars",
       (SELECT count(*) FROM "prompt" p WHERE p."owner_id" = u."id" AND p."status" = 'published'
         AND p."visibility" = 'public' AND p."access" = 'free')::integer AS "published_free"
FROM "user" u;

REVOKE EXECUTE ON FUNCTION "prompy_withdrawal_guard"() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "prompy_admin_lock_withdrawal"(text, uuid, timestamptz) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "prompy_admin_approve_withdrawal"(text, uuid, timestamptz) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "prompy_admin_reject_withdrawal"(text, uuid, text, timestamptz) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "prompy_admin_pay_withdrawal"(text, uuid, text, timestamptz) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "prompy_admin_reveal_payout"(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "prompy_admin_approve_withdrawal"(text, uuid, timestamptz) TO "prompy_admin_site";
GRANT EXECUTE ON FUNCTION "prompy_admin_reject_withdrawal"(text, uuid, text, timestamptz) TO "prompy_admin_site";
GRANT EXECUTE ON FUNCTION "prompy_admin_pay_withdrawal"(text, uuid, text, timestamptz) TO "prompy_admin_site";
GRANT EXECUTE ON FUNCTION "prompy_admin_reveal_payout"(text, uuid) TO "prompy_admin_site";
GRANT SELECT ON "admin_withdrawal_overview", "admin_wallet_overview", "admin_wallet_entries", "admin_topup_log",
  "admin_creator_eligibility" TO "prompy_admin_site";
