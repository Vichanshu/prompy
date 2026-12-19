-- Owner decision (2026-12-19): an admin may handle their own withdrawal request,
-- as admins already may act on their own prompts. Such entries are marked
-- "ownRequest" in the audit log so they can be found later. Grants are unchanged.

CREATE OR REPLACE FUNCTION "prompy_admin_lock_withdrawal"(p_actor text, p_id uuid, p_expected timestamptz)
RETURNS "withdrawal"
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE w "withdrawal";
BEGIN
  PERFORM "prompy_admin_check_admin"(p_actor);
  SELECT * INTO w FROM "withdrawal" WHERE "id" = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'prompy_withdrawal_not_found' USING ERRCODE = 'no_data_found';
  END IF;
  IF p_expected IS NULL OR w."updated_at" IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'prompy_withdrawal_stale' USING ERRCODE = 'serialization_failure';
  END IF;
  RETURN w;
END $$;

CREATE OR REPLACE FUNCTION "prompy_admin_reveal_payout"(p_actor text, p_id uuid)
RETURNS TABLE ("owner_id" text, "sealed" text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE w "withdrawal";
BEGIN
  PERFORM "prompy_admin_check_admin"(p_actor);
  SELECT * INTO w FROM "withdrawal" WHERE "id" = p_id;
  IF NOT FOUND OR w."user_id" IS NULL THEN
    RAISE EXCEPTION 'prompy_withdrawal_not_found' USING ERRCODE = 'no_data_found';
  END IF;
  INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
  VALUES (p_actor, 'withdrawal.reveal', 'withdrawal', w."id"::text, jsonb_build_object('userId', w."user_id"));
  RETURN QUERY SELECT w."user_id", w."payout_sealed";
END $$;

CREATE FUNCTION "prompy_audit_mark_own_withdrawal"() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW."target_type" = 'withdrawal' AND NEW."data" ->> 'userId' = NEW."actor_id" THEN
    NEW."data" := NEW."data" || jsonb_build_object('ownRequest', true);
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION "prompy_audit_mark_own_withdrawal"() FROM PUBLIC;
CREATE TRIGGER "audit_log_mark_own_withdrawal" BEFORE INSERT ON "audit_log"
  FOR EACH ROW EXECUTE FUNCTION "prompy_audit_mark_own_withdrawal"();
