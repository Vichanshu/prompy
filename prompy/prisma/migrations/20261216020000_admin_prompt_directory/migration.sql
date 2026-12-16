-- Admin website prompt directory and prompt page (issue #48). Read-only views
-- with named columns; no table changes. The directory itself comes from the
-- existing admin_prompt_overview. Prompt text is never in these views: it is
-- read only through prompy_admin_read_revision_body (audited) on the review page.
-- Takedown and restore use the existing prompy_moderation_archive / _restore.

-- Every version of a prompt with its state and dates (no text).
CREATE VIEW "admin_prompt_revisions" WITH (security_barrier = true) AS
SELECT
    r."id" AS "revision_id",
    r."prompt_id",
    r."version",
    r."state"::text AS "state",
    r."title",
    r."created_at",
    r."submitted_at",
    r."approved_at",
    (p."published_revision_id" = r."id") AS "is_live"
FROM "prompt_revision" r
JOIN "prompt" p ON p."id" = r."prompt_id";

-- Review decisions on a prompt's versions, with the reviewer's public handle (no email).
CREATE VIEW "admin_prompt_decisions" WITH (security_barrier = true) AS
SELECT
    d."id" AS "decision_id",
    r."prompt_id",
    d."revision_id",
    r."version",
    d."decision"::text AS "decision",
    d."reviewer_id",
    pr."handle"::text AS "reviewer_handle",
    d."note_to_author",
    d."internal_note",
    d."created_at"
FROM "review_decision" d
JOIN "prompt_revision" r ON r."id" = d."revision_id"
LEFT JOIN "profile" pr ON pr."user_id" = d."reviewer_id";

-- Reports about a prompt, with the reporter's public handle (no email). The
-- free text a reporter wrote is cut at 1,000 characters.
CREATE VIEW "admin_prompt_reports" WITH (security_barrier = true) AS
SELECT
    rp."id" AS "report_id",
    rp."prompt_id",
    rp."reason"::text AS "reason",
    rp."status"::text AS "status",
    rp."reporter_id",
    pr."handle"::text AS "reporter_handle",
    left(rp."details", 1000) AS "details",
    rp."created_at",
    rp."handled_at",
    rp."resolution_note"
FROM "report" rp
LEFT JOIN "profile" pr ON pr."user_id" = rp."reporter_id";

GRANT SELECT ON "admin_prompt_revisions", "admin_prompt_decisions", "admin_prompt_reports" TO "prompy_admin_site";
