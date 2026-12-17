-- Review fixes for the test records (issue #54), after migration 20261217020000 was applied.
--
-- A version keeps its id when its owner withdraws it, edits it and submits it again; only
-- "submitted_at" changes (the review decisions are bound to it for the same reason, see
-- migration 20261215070000). A test record was tied to the id alone, so a pass recorded for
-- the text the tester read could mark the edited text as Tested, and a form left open in a
-- tab could record a result against text it never showed.
--
-- 1. Each record keeps the submission it was recorded for ("submission_at"), and the
--    labels count only records for the version's current submission. Earlier records stay
--    as history and are shown as no longer counting. A fresh pass for the new submission
--    makes the version Tested again.
-- 2. Recording takes the submission time the tester's page showed, checks it under a row
--    lock, and refuses a stale one (prompy_test_stale).
-- 3. Recording the same result again right after it (a double click, within two minutes, when
--    it is still the newest record of the version) returns that record instead of adding a
--    duplicate. Recorders of one version are serialized by a row lock.

ALTER TABLE "revision_test" ADD COLUMN "submission_at" TIMESTAMPTZ(3);

DROP FUNCTION "prompy_admin_record_test"(text, uuid, text, date, text, text);

CREATE FUNCTION "prompy_admin_record_test"(
    p_actor TEXT, p_revision UUID, p_submitted_at TIMESTAMPTZ, p_model TEXT, p_tested_on DATE, p_outcome TEXT, p_notes TEXT
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    r "prompt_revision";
    v_owner TEXT;
    v_model TEXT := btrim(coalesce(p_model, ''));
    v_notes TEXT := nullif(btrim(coalesce(p_notes, '')), '');
    v_id UUID;
BEGIN
    PERFORM "prompy_admin_check_staff"(p_actor);
    -- A row lock: an owner's withdraw or resubmit waits for this record to finish, and two
    -- recorders of the same version go one after the other (so a double click adds one record).
    SELECT * INTO r FROM "prompt_revision" WHERE "id" = p_revision FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'prompy_test_not_found' USING ERRCODE = 'no_data_found';
    END IF;
    IF r."state" NOT IN ('submitted', 'approved') THEN
        RAISE EXCEPTION 'prompy_test_state' USING ERRCODE = 'check_violation';
    END IF;
    IF p_submitted_at IS NULL OR r."submitted_at" IS DISTINCT FROM p_submitted_at THEN
        RAISE EXCEPTION 'prompy_test_stale' USING ERRCODE = 'serialization_failure';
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

    -- A double submit: the newest record of this version is the same person's identical result,
    -- made within two minutes. Only the newest counts, so pass, fail, pass is three records.
    SELECT n."id" INTO v_id FROM (
        SELECT t.* FROM "revision_test" t WHERE t."revision_id" = p_revision
         ORDER BY t."created_at" DESC, t."id" DESC LIMIT 1
    ) n
     WHERE n."tested_by" = p_actor AND n."submission_at" IS NOT DISTINCT FROM r."submitted_at"
       AND lower(btrim(n."model_name")) = lower(v_model) AND n."tested_on" = p_tested_on AND n."outcome" = p_outcome::"test_outcome"
       AND n."notes" IS NOT DISTINCT FROM v_notes AND n."created_at" > CURRENT_TIMESTAMP - interval '2 minutes';
    IF v_id IS NOT NULL THEN
        RETURN v_id;
    END IF;

    INSERT INTO "revision_test" ("id", "revision_id", "tested_by", "model_name", "tested_on", "outcome", "notes", "submission_at")
    VALUES (uuidv7(), p_revision, p_actor, v_model, p_tested_on, p_outcome::"test_outcome", v_notes, r."submitted_at")
    RETURNING "id" INTO v_id;
    INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
    VALUES (p_actor, 'revision.test_record', 'prompt_revision', p_revision::text,
            jsonb_build_object('promptId', r."prompt_id", 'version', r."version", 'outcome', p_outcome, 'model', v_model, 'testedOn', p_tested_on::text));
    RETURN v_id;
END $$;

REVOKE EXECUTE ON FUNCTION "prompy_admin_record_test"(text, uuid, timestamptz, text, date, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "prompy_admin_record_test"(text, uuid, timestamptz, text, date, text, text) TO "prompy_admin_site";

-- Records listed with whether they belong to the version's current submission (new columns go last).
CREATE OR REPLACE VIEW "admin_revision_tests" WITH (security_barrier = true) AS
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
    t."created_at",
    (t."submission_at" IS NOT NULL AND t."submission_at" IS NOT DISTINCT FROM r."submitted_at") AS "is_current"
FROM "revision_test" t
JOIN "prompt_revision" r ON r."id" = t."revision_id"
LEFT JOIN "profile" pr ON pr."user_id" = t."tested_by";

-- Labels count only the records for the current submission; the earlier ones are counted apart.
CREATE OR REPLACE VIEW "admin_revision_labels" WITH (security_barrier = true) AS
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
               AND t."submission_at" IS NOT NULL AND t."submission_at" IS NOT DISTINCT FROM r."submitted_at"
             ORDER BY lower(btrim(t."model_name")), t."created_at" DESC, t."id" DESC
        ) newest WHERE newest."outcome" = 'pass'
    ) AS "tested",
    (SELECT count(*) FROM "revision_test" t WHERE t."revision_id" = r."id" AND t."outcome" = 'pass'
        AND t."submission_at" IS NOT NULL AND t."submission_at" IS NOT DISTINCT FROM r."submitted_at")::integer AS "passes",
    (SELECT count(*) FROM "revision_test" t WHERE t."revision_id" = r."id" AND t."outcome" = 'fail'
        AND t."submission_at" IS NOT NULL AND t."submission_at" IS NOT DISTINCT FROM r."submitted_at")::integer AS "fails",
    (SELECT max(t."tested_on") FROM "revision_test" t WHERE t."revision_id" = r."id"
        AND t."submission_at" IS NOT NULL AND t."submission_at" IS NOT DISTINCT FROM r."submitted_at") AS "last_tested_on",
    r."submitted_at",
    (SELECT count(*) FROM "revision_test" t WHERE t."revision_id" = r."id"
        AND (t."submission_at" IS NULL OR t."submission_at" IS DISTINCT FROM r."submitted_at"))::integer AS "earlier_records"
FROM "prompt_revision" r;
