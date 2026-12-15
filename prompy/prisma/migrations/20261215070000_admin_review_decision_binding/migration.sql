-- Review decisions bound to the submission the reviewer loaded (issue #47 review fix).
--
-- A revision keeps its id when its owner withdraws it, edits it and submits it
-- again; only "submitted_at" changes. A review page left open in a tab could then
-- approve text the reviewer never read. These wrappers take the "submitted_at" the
-- reviewer saw and refuse ('prompy_review_stale') when it no longer matches, under
-- the same lock the decision itself takes. A fresh page for the new submission
-- carries the new value, so it still works.
--
-- The admin role may run these wrappers and no longer the three unbound functions
-- (the main app and the owner keep using those).

CREATE FUNCTION "prompy_admin_review_bind"(p_revision UUID, p_submitted_at TIMESTAMPTZ) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    PERFORM "prompy_review_lock"(p_revision);
    IF NOT EXISTS (
        SELECT 1 FROM "prompt_revision" WHERE "id" = p_revision AND "submitted_at" IS NOT DISTINCT FROM p_submitted_at
    ) THEN
        RAISE EXCEPTION 'prompy_review_stale' USING ERRCODE = 'serialization_failure';
    END IF;
END $$;

CREATE FUNCTION "prompy_admin_review_approve"(p_revision UUID, p_reviewer TEXT, p_note TEXT, p_submitted_at TIMESTAMPTZ)
RETURNS publication_status
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    PERFORM "prompy_admin_review_bind"(p_revision, p_submitted_at);
    RETURN "prompy_review_approve"(p_revision, p_reviewer, p_note);
END $$;

CREATE FUNCTION "prompy_admin_review_request_changes"(p_revision UUID, p_reviewer TEXT, p_note_to_author TEXT, p_internal_note TEXT, p_submitted_at TIMESTAMPTZ)
RETURNS publication_status
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    PERFORM "prompy_admin_review_bind"(p_revision, p_submitted_at);
    RETURN "prompy_review_request_changes"(p_revision, p_reviewer, p_note_to_author, p_internal_note);
END $$;

CREATE FUNCTION "prompy_admin_review_reject"(p_revision UUID, p_reviewer TEXT, p_note_to_author TEXT, p_internal_note TEXT, p_submitted_at TIMESTAMPTZ)
RETURNS publication_status
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    PERFORM "prompy_admin_review_bind"(p_revision, p_submitted_at);
    RETURN "prompy_review_reject"(p_revision, p_reviewer, p_note_to_author, p_internal_note);
END $$;

REVOKE EXECUTE ON FUNCTION "prompy_admin_review_bind"(uuid, timestamptz) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "prompy_admin_review_approve"(uuid, text, text, timestamptz) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "prompy_admin_review_request_changes"(uuid, text, text, text, timestamptz) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "prompy_admin_review_reject"(uuid, text, text, text, timestamptz) FROM PUBLIC;

REVOKE EXECUTE ON FUNCTION
    "prompy_review_approve"(uuid, text, text),
    "prompy_review_request_changes"(uuid, text, text, text),
    "prompy_review_reject"(uuid, text, text, text)
FROM "prompy_admin_site";

GRANT EXECUTE ON FUNCTION
    "prompy_admin_review_approve"(uuid, text, text, timestamptz),
    "prompy_admin_review_request_changes"(uuid, text, text, text, timestamptz),
    "prompy_admin_review_reject"(uuid, text, text, text, timestamptz)
TO "prompy_admin_site";
