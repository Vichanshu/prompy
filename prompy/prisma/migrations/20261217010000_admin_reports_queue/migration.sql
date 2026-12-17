-- Reports moderation queue for the admin website (issue #53).
--
-- Read side: three views (the queue, one report's detail, and prompts that share the
-- same content hash). Write side: two audited functions the admin role may run. The admin
-- role never writes `report` directly. Reporter identity is a handle only, for staff;
-- nothing here is readable by the creator, and the only report text exposed is the
-- reporter's own "details" (capped at 1000 characters).

-- One row per report, with the reported prompt's title and state and how many reports
-- the prompt has. `updated_at` is the version a resolve is bound to.
CREATE VIEW "admin_report_queue" WITH (security_barrier = true) AS
SELECT
    rp."id" AS "report_id",
    rp."prompt_id",
    p."slug",
    coalesce(pub."title", lr."title") AS "prompt_title",
    p."status"::text AS "prompt_status",
    p."is_seed",
    p."owner_id",
    rp."reason"::text AS "reason",
    rp."status"::text AS "status",
    rp."reporter_id",
    pr."handle"::text AS "reporter_handle",
    rp."created_at",
    rp."handled_at",
    rp."updated_at",
    (SELECT count(*) FROM "report" x WHERE x."prompt_id" = rp."prompt_id")::integer AS "prompt_report_count",
    (SELECT count(*) FROM "report" x WHERE x."prompt_id" = rp."prompt_id" AND x."status" = 'open')::integer AS "prompt_open_count"
FROM "report" rp
JOIN "prompt" p ON p."id" = rp."prompt_id"
LEFT JOIN "profile" pr ON pr."user_id" = rp."reporter_id"
LEFT JOIN "prompt_revision" pub ON pub."id" = p."published_revision_id"
LEFT JOIN LATERAL (
    SELECT r."title" FROM "prompt_revision" r WHERE r."prompt_id" = p."id" ORDER BY r."version" DESC LIMIT 1
) lr ON TRUE;

-- One report with everything the report page needs besides the prompt text, which is
-- read through the audited prompy_admin_read_revision_body.
CREATE VIEW "admin_report_detail" WITH (security_barrier = true) AS
SELECT
    q."report_id",
    q."prompt_id",
    q."slug",
    q."prompt_title",
    q."prompt_status",
    q."is_seed",
    q."owner_id",
    o."handle"::text AS "owner_handle",
    q."reason",
    q."status",
    q."reporter_id",
    q."reporter_handle",
    q."created_at",
    q."handled_at",
    q."updated_at",
    left(rp."details", 1000) AS "details",
    rp."resolution_note",
    hp."handle"::text AS "handled_by_handle",
    coalesce(rp."revision_id", p."published_revision_id", lr."id") AS "revision_id",
    (SELECT count(*) FROM "prompt" x WHERE x."owner_id" = p."owner_id")::integer AS "owner_prompts",
    (SELECT count(*) FROM "report" x JOIN "prompt" xp ON xp."id" = x."prompt_id" WHERE xp."owner_id" = p."owner_id")::integer AS "owner_reports",
    (SELECT count(*) FROM "report" x JOIN "prompt" xp ON xp."id" = x."prompt_id" WHERE xp."owner_id" = p."owner_id" AND x."status" = 'actioned')::integer AS "owner_reports_actioned",
    (SELECT count(*) FROM "report" x WHERE x."reporter_id" = rp."reporter_id")::integer AS "reporter_reports",
    (SELECT count(*) FROM "report" x WHERE x."reporter_id" = rp."reporter_id" AND x."status" = 'dismissed')::integer AS "reporter_dismissed"
FROM "admin_report_queue" q
JOIN "report" rp ON rp."id" = q."report_id"
JOIN "prompt" p ON p."id" = q."prompt_id"
LEFT JOIN "profile" o ON o."user_id" = p."owner_id"
LEFT JOIN "profile" hp ON hp."user_id" = rp."handled_by"
LEFT JOIN LATERAL (
    SELECT r."id" FROM "prompt_revision" r WHERE r."prompt_id" = p."id" ORDER BY r."version" DESC LIMIT 1
) lr ON TRUE;

-- Other prompts with a version whose content hash equals a version of this prompt:
-- possible copies. The hash itself is never exposed.
CREATE VIEW "admin_content_matches" WITH (security_barrier = true) AS
SELECT DISTINCT
    a."prompt_id",
    b."prompt_id" AS "other_prompt_id",
    op."slug" AS "other_slug",
    b."title" AS "other_title",
    op."status"::text AS "other_status",
    opr."handle"::text AS "other_owner_handle",
    op."created_at" AS "other_created_at"
FROM "prompt_revision" a
JOIN "prompt_revision" b ON b."content_hash" = a."content_hash" AND b."prompt_id" <> a."prompt_id"
JOIN "prompt" op ON op."id" = b."prompt_id"
LEFT JOIN "profile" opr ON opr."user_id" = op."owner_id"
WHERE a."content_hash" IS NOT NULL AND a."content_hash" <> '';

-- A resolution note: trimmed, 1 to 2,000 characters.
CREATE FUNCTION "prompy_admin_report_note"(p_note TEXT) RETURNS TEXT
LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $$
DECLARE
    v_note TEXT := btrim(coalesce(p_note, ''));
BEGIN
    IF v_note = '' THEN
        RAISE EXCEPTION 'prompy_report_note_required' USING ERRCODE = 'check_violation';
    END IF;
    IF char_length(v_note) > 2000 THEN
        RAISE EXCEPTION 'prompy_report_note_too_long' USING ERRCODE = 'check_violation';
    END IF;
    RETURN v_note;
END $$;

-- Dismisses or actions one open report. Refused as stale when the report is no longer
-- open or changed since the page loaded (`p_expected` is its `updated_at`), so another
-- reviewer's decision is never overwritten. A reviewer cannot resolve a report about
-- their own prompt.
CREATE FUNCTION "prompy_admin_resolve_report"(p_actor TEXT, p_report UUID, p_status TEXT, p_note TEXT, p_expected TIMESTAMPTZ)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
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
    IF v_owner IS NOT NULL AND v_owner = p_actor THEN
        RAISE EXCEPTION 'prompy_report_self' USING ERRCODE = 'insufficient_privilege';
    END IF;

    UPDATE "report"
       SET "status" = p_status::"report_status", "handled_by" = p_actor, "handled_at" = CURRENT_TIMESTAMP,
           "resolution_note" = v_note, "updated_at" = CURRENT_TIMESTAMP
     WHERE "id" = p_report;
    INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
    VALUES (p_actor, 'report.resolve', 'report', p_report::text,
            jsonb_build_object('status', p_status, 'promptId', r."prompt_id", 'reason', r."reason"::text, 'noteLength', char_length(v_note)));
END $$;

-- Dismisses open reports from one reporter in one step (admins only, at most 50). It
-- takes exactly the ids the confirm page listed, and only those that are still open
-- and really are that reporter's; anything already handled is left alone and not counted.
-- Returns how many were dismissed. One audit entry records the reporter and the ids.
CREATE FUNCTION "prompy_admin_bulk_dismiss_reporter"(p_actor TEXT, p_reporter TEXT, p_note TEXT, p_ids UUID[])
RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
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
        SELECT "id" FROM "report"
         WHERE "id" = ANY (p_ids) AND "reporter_id" = p_reporter AND "status" = 'open'
         ORDER BY "id" FOR UPDATE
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
END $$;

REVOKE EXECUTE ON FUNCTION "prompy_admin_report_note"(text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "prompy_admin_resolve_report"(text, uuid, text, text, timestamptz) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "prompy_admin_bulk_dismiss_reporter"(text, text, text, uuid[]) FROM PUBLIC;
GRANT SELECT ON "admin_report_queue", "admin_report_detail", "admin_content_matches" TO "prompy_admin_site";
GRANT EXECUTE ON FUNCTION "prompy_admin_resolve_report"(text, uuid, text, text, timestamptz),
                          "prompy_admin_bulk_dismiss_reporter"(text, text, text, uuid[]) TO "prompy_admin_site";
