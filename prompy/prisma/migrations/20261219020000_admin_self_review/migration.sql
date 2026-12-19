-- Admins are reviewers too, and only admins may decide on their own prompts (issue: admin hierarchy).
--
-- Until now nobody, whatever their role, could review, take down, record a test run for or
-- resolve a report about their own prompt. The rule is now by role: a reviewer still cannot act on
-- their own prompt (another reviewer or an admin must), but an admin or the superadmin can, and
-- reports about their own prompts are no longer hidden from them. Everything else is unchanged:
-- the actor must still be unbanned staff, a ban or role change still ends staff sessions, and the
-- audit entry now says when the actor acted on their own prompt.
--
-- Nothing here changes a table or a grant. It adds a helper and a trigger and replaces four
-- functions with the same signatures (so their privileges stay): the shared reviewer check used
-- by approve, request changes, reject, takedown and restore; resolve report; bulk dismiss
-- (no longer leaves out the acting admin's own prompts); and record test.

-- Who may act on their own prompts: an unbanned admin or superadmin.
CREATE FUNCTION "prompy_staff_may_decide_own"(p_user TEXT) RETURNS boolean
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
    SELECT EXISTS (
        SELECT 1 FROM "user" u
         WHERE u."id" = p_user
           AND string_to_array(replace(coalesce(u."role", ''), ' ', ''), ',') && ARRAY['admin', 'superadmin']
           AND NOT (coalesce(u."banned", false) AND (u."ban_expires" IS NULL OR u."ban_expires" > CURRENT_TIMESTAMP))
    )
$$;
REVOKE EXECUTE ON FUNCTION "prompy_staff_may_decide_own"(text) FROM PUBLIC;

-- The shared check behind review, takedown and restore.
CREATE OR REPLACE FUNCTION public.prompy_review_check_reviewer(p_reviewer text, p_owner text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM "user" u
         WHERE u."id" = p_reviewer
           AND string_to_array(replace(coalesce(u."role", ''), ' ', ''), ',') && ARRAY['reviewer', 'admin', 'superadmin']
           AND NOT (coalesce(u."banned", false)
                    AND (u."ban_expires" IS NULL OR u."ban_expires" > CURRENT_TIMESTAMP))
    ) THEN
        RAISE EXCEPTION 'prompy_review_not_staff' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF p_owner IS NOT DISTINCT FROM p_reviewer AND NOT "prompy_staff_may_decide_own"(p_reviewer) THEN
        RAISE EXCEPTION 'prompy_review_self' USING ERRCODE = 'insufficient_privilege';
    END IF;
END $function$;

-- Resolving a report about your own prompt.
CREATE OR REPLACE FUNCTION public.prompy_admin_resolve_report(p_actor text, p_report uuid, p_status text, p_note text, p_expected timestamp with time zone)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    r "report";
    v_owner TEXT;
    v_note TEXT;
BEGIN
    PERFORM "prompy_admin_check_staff"(p_actor);
    IF p_status NOT IN ('actioned', 'dismissed') THEN
        RAISE EXCEPTION 'prompy_report_status' USING ERRCODE = 'check_violation';
    END IF;
    v_note := "prompy_admin_report_note"(p_note);
    SELECT * INTO r FROM "report" WHERE "id" = p_report FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'prompy_report_not_found' USING ERRCODE = 'no_data_found';
    END IF;
    IF r."status" <> 'open' OR r."updated_at" IS DISTINCT FROM p_expected THEN
        RAISE EXCEPTION 'prompy_report_stale' USING ERRCODE = 'serialization_failure';
    END IF;
    SELECT "owner_id" INTO v_owner FROM "prompt" WHERE "id" = r."prompt_id";
    IF v_owner IS NOT NULL AND v_owner = p_actor AND NOT "prompy_staff_may_decide_own"(p_actor) THEN
        RAISE EXCEPTION 'prompy_report_self' USING ERRCODE = 'insufficient_privilege';
    END IF;

    UPDATE "report"
       SET "status" = p_status::"report_status", "handled_by" = p_actor, "handled_at" = CURRENT_TIMESTAMP,
           "resolution_note" = v_note, "updated_at" = CURRENT_TIMESTAMP
     WHERE "id" = p_report;
    INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
    VALUES (p_actor, 'report.resolve', 'report', p_report::text,
            jsonb_build_object('status', p_status, 'promptId', r."prompt_id", 'reason', r."reason"::text, 'noteLength', char_length(v_note)));
END $function$;

-- Bulk dismiss no longer leaves out the acting admin's own prompts (the function is admin-only).
CREATE OR REPLACE FUNCTION public.prompy_admin_bulk_dismiss_reporter(p_actor text, p_reporter text, p_note text, p_ids uuid[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_note TEXT;
    v_done UUID[];
BEGIN
    PERFORM "prompy_admin_check_admin"(p_actor);
    v_note := "prompy_admin_report_note"(p_note);
    IF p_reporter IS NULL OR p_reporter = '' OR p_ids IS NULL OR cardinality(p_ids) = 0 OR cardinality(p_ids) > 50 THEN
        RAISE EXCEPTION 'prompy_report_bulk_size' USING ERRCODE = 'check_violation';
    END IF;
    IF p_reporter = p_actor THEN
        RAISE EXCEPTION 'prompy_report_self' USING ERRCODE = 'insufficient_privilege';
    END IF;

    WITH locked AS (
        SELECT r."id" FROM "report" r
          JOIN "prompt" p ON p."id" = r."prompt_id"
         WHERE r."id" = ANY (p_ids) AND r."reporter_id" = p_reporter AND r."status" = 'open'
         ORDER BY r."id" FOR UPDATE OF r
    ), done AS (
        UPDATE "report" r
           SET "status" = 'dismissed', "handled_by" = p_actor, "handled_at" = CURRENT_TIMESTAMP,
               "resolution_note" = v_note, "updated_at" = CURRENT_TIMESTAMP
          FROM locked l
         WHERE r."id" = l."id"
        RETURNING r."id"
    )
    SELECT coalesce(array_agg("id"), ARRAY[]::uuid[]) INTO v_done FROM done;

    IF cardinality(v_done) > 0 THEN
        INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
        VALUES (p_actor, 'report.bulk_dismiss', 'user', p_reporter,
                jsonb_build_object('count', cardinality(v_done), 'reportIds', to_jsonb(v_done), 'noteLength', char_length(v_note)));
    END IF;
    RETURN cardinality(v_done);
END $function$;

-- Recording a test run on your own prompt.
CREATE OR REPLACE FUNCTION public.prompy_admin_record_test(p_actor text, p_revision uuid, p_submitted_at timestamp with time zone, p_model text, p_tested_on date, p_outcome text, p_notes text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
    IF v_owner IS NOT NULL AND v_owner = p_actor AND NOT "prompy_staff_may_decide_own"(p_actor) THEN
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
END $function$;

-- Marks an audit entry "ownPrompt" when the actor acted on a prompt they own, so self-review by an
-- admin can be found later. Only for the staff actions on a prompt; the entry is otherwise as before.
CREATE FUNCTION "prompy_audit_mark_own"() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
    v_prompt UUID;
    v_owner TEXT;
BEGIN
    IF NEW."actor_id" IS NULL OR NEW."action" NOT IN
       ('review.approve', 'review.request_changes', 'review.reject', 'moderation.archive', 'moderation.restore', 'revision.test_record', 'report.resolve') THEN
        RETURN NEW;
    END IF;
    BEGIN
        v_prompt := CASE WHEN NEW."target_type" = 'prompt' THEN NEW."target_id"::uuid ELSE (NEW."data" ->> 'promptId')::uuid END;
    EXCEPTION WHEN invalid_text_representation THEN
        RETURN NEW;
    END;
    SELECT "owner_id" INTO v_owner FROM "prompt" WHERE "id" = v_prompt;
    IF v_owner IS NOT NULL AND v_owner = NEW."actor_id" THEN
        NEW."data" := coalesce(NEW."data", '{}'::jsonb) || jsonb_build_object('ownPrompt', true);
    END IF;
    RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION "prompy_audit_mark_own"() FROM PUBLIC;
CREATE TRIGGER "audit_log_mark_own" BEFORE INSERT ON "audit_log"
    FOR EACH ROW EXECUTE FUNCTION "prompy_audit_mark_own"();
