-- Test records for the "Reviewed" and "Tested" labels (issue #54).
--
-- Records are append-only: a wrong record is corrected by a new one, never an edit. The
-- admin role reads two views and runs one audited function; it has no write grant on
-- `revision_test`. The tester is always the signed-in staff member (the function's actor),
-- never a form field.
--
-- Label rules (also what the app's labels, issue #18, should read):
--   Reviewed = the version has an approving review decision.
--   Tested   = for at least one model, the newest record is a pass. Each record needs a
--              model name and a date. A newer fail for the same model takes the label
--              away again, which is how a wrong pass is corrected.

-- Records cannot be edited. The only change allowed is clearing the tester when that
-- account is deleted (ON DELETE SET NULL), exactly like the review decisions.
CREATE TRIGGER "revision_test_append_only" BEFORE UPDATE ON "revision_test"
    FOR EACH ROW EXECUTE FUNCTION "prompy_append_only"('tested_by');

-- Bounds on what a record may hold. NOT VALID checks new rows without scanning old ones.
ALTER TABLE "revision_test"
    ADD CONSTRAINT "revision_test_model_len" CHECK (char_length(btrim("model_name")) BETWEEN 1 AND 80) NOT VALID,
    ADD CONSTRAINT "revision_test_notes_len" CHECK ("notes" IS NULL OR char_length("notes") <= 1000) NOT VALID;

-- Every test record with the tester's handle.
CREATE VIEW "admin_revision_tests" WITH (security_barrier = true) AS
SELECT
    t."id" AS "test_id",
    t."revision_id",
    r."prompt_id",
    r."version",
    t."model_name",
    t."tested_on",
    t."outcome"::text AS "outcome",
    t."notes",
    t."tested_by",
    pr."handle"::text AS "tester_handle",
    t."created_at"
FROM "revision_test" t
JOIN "prompt_revision" r ON r."id" = t."revision_id"
LEFT JOIN "profile" pr ON pr."user_id" = t."tested_by";

-- The two labels per version, from the rules above.
CREATE VIEW "admin_revision_labels" WITH (security_barrier = true) AS
SELECT
    r."id" AS "revision_id",
    r."prompt_id",
    r."version",
    r."state"::text AS "state",
    EXISTS (SELECT 1 FROM "review_decision" d WHERE d."revision_id" = r."id" AND d."decision" = 'approve') AS "reviewed",
    EXISTS (
        SELECT 1 FROM (
            SELECT DISTINCT ON (lower(btrim(t."model_name"))) t."outcome"
              FROM "revision_test" t
             WHERE t."revision_id" = r."id" AND btrim(t."model_name") <> ''
             ORDER BY lower(btrim(t."model_name")), t."created_at" DESC, t."id" DESC
        ) newest WHERE newest."outcome" = 'pass'
    ) AS "tested",
    (SELECT count(*) FROM "revision_test" t WHERE t."revision_id" = r."id" AND t."outcome" = 'pass')::integer AS "passes",
    (SELECT count(*) FROM "revision_test" t WHERE t."revision_id" = r."id" AND t."outcome" = 'fail')::integer AS "fails",
    (SELECT max(t."tested_on") FROM "revision_test" t WHERE t."revision_id" = r."id") AS "last_tested_on"
FROM "prompt_revision" r;

-- Adds one test record to a submitted or approved version. Refused for a version the
-- actor owns, an unknown version, a future date, a date before the version existed, a
-- blank or over-long model name (80), notes over 1,000 characters, or an outcome other
-- than pass or fail. Returns the new record's id.
CREATE FUNCTION "prompy_admin_record_test"(p_actor TEXT, p_revision UUID, p_model TEXT, p_tested_on DATE, p_outcome TEXT, p_notes TEXT)
RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    r "prompt_revision";
    v_owner TEXT;
    v_model TEXT := btrim(coalesce(p_model, ''));
    v_notes TEXT := nullif(btrim(coalesce(p_notes, '')), '');
    v_id UUID;
BEGIN
    PERFORM "prompy_admin_check_staff"(p_actor);
    SELECT * INTO r FROM "prompt_revision" WHERE "id" = p_revision;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'prompy_test_not_found' USING ERRCODE = 'no_data_found';
    END IF;
    IF r."state" NOT IN ('submitted', 'approved') THEN
        RAISE EXCEPTION 'prompy_test_state' USING ERRCODE = 'check_violation';
    END IF;
    SELECT "owner_id" INTO v_owner FROM "prompt" WHERE "id" = r."prompt_id";
    IF v_owner IS NOT NULL AND v_owner = p_actor THEN
        RAISE EXCEPTION 'prompy_test_self' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF v_model = '' OR char_length(v_model) > 80 OR v_model ~ '[[:cntrl:]]' THEN
        RAISE EXCEPTION 'prompy_test_model' USING ERRCODE = 'check_violation';
    END IF;
    IF p_outcome IS NULL OR p_outcome NOT IN ('pass', 'fail') THEN
        RAISE EXCEPTION 'prompy_test_outcome' USING ERRCODE = 'check_violation';
    END IF;
    IF p_tested_on IS NULL THEN
        RAISE EXCEPTION 'prompy_test_date' USING ERRCODE = 'check_violation';
    END IF;
    IF p_tested_on > (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date THEN
        RAISE EXCEPTION 'prompy_test_future' USING ERRCODE = 'check_violation';
    END IF;
    IF p_tested_on < (r."created_at" AT TIME ZONE 'UTC')::date THEN
        RAISE EXCEPTION 'prompy_test_date' USING ERRCODE = 'check_violation';
    END IF;
    IF v_notes IS NOT NULL AND (char_length(v_notes) > 1000 OR v_notes ~ '[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]') THEN
        RAISE EXCEPTION 'prompy_test_notes' USING ERRCODE = 'check_violation';
    END IF;

    INSERT INTO "revision_test" ("id", "revision_id", "tested_by", "model_name", "tested_on", "outcome", "notes")
    VALUES (uuidv7(), p_revision, p_actor, v_model, p_tested_on, p_outcome::"test_outcome", v_notes)
    RETURNING "id" INTO v_id;
    INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
    VALUES (p_actor, 'revision.test_record', 'prompt_revision', p_revision::text,
            jsonb_build_object('promptId', r."prompt_id", 'version', r."version", 'outcome', p_outcome, 'model', v_model, 'testedOn', p_tested_on::text));
    RETURN v_id;
END $$;

REVOKE EXECUTE ON FUNCTION "prompy_admin_record_test"(text, uuid, text, date, text, text) FROM PUBLIC;
GRANT SELECT ON "admin_revision_tests", "admin_revision_labels" TO "prompy_admin_site";
GRANT EXECUTE ON FUNCTION "prompy_admin_record_test"(text, uuid, text, date, text, text) TO "prompy_admin_site";
