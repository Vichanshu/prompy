-- Review fixes for the admin database role (issue #41, PR review).
-- Kept as its own migration because 20261215010000_admin_database_role was
-- already applied to the Neon test branch.

-- ---------------------------------------------------------------------------
-- 1. A pending refund is not a refunded amount.
--    refunded_minor now counts processed refunds only; pending ones get their own
--    column. New columns go last, as CREATE OR REPLACE VIEW requires.
-- ---------------------------------------------------------------------------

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
               WHERE rf."payment_id" = pay."id" AND rf."status" = 'pending'), 0)::integer AS "pending_refund_minor"
FROM "payment" pay
JOIN "purchase_order" o ON o."id" = pay."order_id";

-- ---------------------------------------------------------------------------
-- 2. Search admin actions are audited.
--    The role has no INSERT on audit_log, so it cannot record
--    prompy_search_admin_reindex / _retry_failed itself. It now runs wrappers
--    that check the actor is an unbanned admin, do the work and write the
--    audit row in the same transaction. The role loses direct EXECUTE on the
--    unaudited functions.
-- ---------------------------------------------------------------------------

-- Admin only: an existing, unbanned user whose role includes admin.
CREATE FUNCTION "prompy_admin_check_admin"(p_actor TEXT) RETURNS void
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM "user" u
         WHERE u."id" = p_actor
           AND 'admin' = ANY (string_to_array(replace(coalesce(u."role", ''), ' ', ''), ','))
           AND NOT (coalesce(u."banned", false)
                    AND (u."ban_expires" IS NULL OR u."ban_expires" > CURRENT_TIMESTAMP))
    ) THEN
        RAISE EXCEPTION 'prompy_admin_not_admin' USING ERRCODE = 'insufficient_privilege';
    END IF;
END $$;

-- Queues embedding for the given prompts (or every indexed prompt when NULL).
-- Returns the number of prompts with a waiting job.
CREATE FUNCTION "prompy_admin_search_reindex"(p_actor TEXT, p_prompt_ids uuid[] DEFAULT NULL, p_force boolean DEFAULT false)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_queued integer;
BEGIN
    PERFORM "prompy_admin_check_admin"(p_actor);
    v_queued := "prompy_search_admin_reindex"(p_prompt_ids, p_force);
    INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
    VALUES (p_actor, 'search.reindex', 'search_index', 'all',
            jsonb_build_object(
                'scope', CASE WHEN p_prompt_ids IS NULL THEN 'all' ELSE 'prompts' END,
                'requested', CASE WHEN p_prompt_ids IS NULL THEN NULL ELSE cardinality(p_prompt_ids) END,
                'promptIds', CASE WHEN p_prompt_ids IS NULL THEN NULL ELSE to_jsonb(p_prompt_ids[1:100]) END,
                'force', p_force,
                'queued', v_queued));
    RETURN v_queued;
END $$;

-- Gives failed embedding jobs a fresh set of attempts. Returns the number re-queued.
CREATE FUNCTION "prompy_admin_search_retry_failed"(p_actor TEXT)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_requeued integer;
BEGIN
    PERFORM "prompy_admin_check_admin"(p_actor);
    v_requeued := "prompy_search_admin_retry_failed"();
    INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
    VALUES (p_actor, 'search.retry_failed', 'search_index', 'all',
            jsonb_build_object('requeued', v_requeued));
    RETURN v_requeued;
END $$;

REVOKE EXECUTE ON FUNCTION "prompy_admin_check_admin"(text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "prompy_admin_search_reindex"(text, uuid[], boolean) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "prompy_admin_search_retry_failed"(text) FROM PUBLIC;

REVOKE EXECUTE ON FUNCTION
    "prompy_search_admin_reindex"(uuid[], boolean),
    "prompy_search_admin_retry_failed"()
FROM "prompy_admin_site";

GRANT EXECUTE ON FUNCTION
    "prompy_admin_search_reindex"(text, uuid[], boolean),
    "prompy_admin_search_retry_failed"(text)
TO "prompy_admin_site";

-- ---------------------------------------------------------------------------
-- 3. The audit boundary of reading prompt text, stated where it lives.
-- ---------------------------------------------------------------------------

COMMENT ON FUNCTION "prompy_admin_read_revision_body"(uuid, text) IS
    'Returns prompt text and writes a revision.body_view audit row in the caller''s own transaction. '
    'Called as a single statement (autocommit) the read and its audit row commit together. A caller that '
    'opens a transaction and rolls it back also loses the audit row; a function cannot commit outside its '
    'caller''s transaction. The admin site must always call it in autocommit; a stronger boundary is decided '
    'with the audited-action pipeline (issue #43).';
