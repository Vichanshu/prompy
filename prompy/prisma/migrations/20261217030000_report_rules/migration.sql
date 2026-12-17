-- Prompt reporting rules (issue 17).
--
-- 1. A report may only be filed by a known user (reporter_id is required on
--    insert; it stays nullable only so ON DELETE SET NULL works if an account
--    is later deleted), in the initial 'open' state with no resolution fields,
--    with written details (at least 10 non-whitespace characters; the existing
--    report_details_length CHECK caps it at 2,000), against a prompt the
--    reporter does not own that is either:
--      - publicly listed (public, published, with a published revision and
--        published_at, owned by a creator who is not actively banned), OR
--      - an owner-archived paid prompt (archived, not taken down by staff,
--        paid, with a published revision, owner not actively banned) for which
--        the reporter holds an active entitlement.
--
--    The prompt row is locked FOR SHARE so a report cannot slip in while the
--    prompt is being unpublished or taken down; reports never update the
--    prompt row, so there is no lock-upgrade deadlock.
CREATE FUNCTION "prompy_report_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    owner_id text;
    reportable boolean;
BEGIN
    IF NEW."reporter_id" IS NULL THEN
        RAISE EXCEPTION 'prompy_report_reporter_required' USING ERRCODE = 'check_violation';
    END IF;

    IF NEW."status" <> 'open'
       OR NEW."handled_by" IS NOT NULL
       OR NEW."handled_at" IS NOT NULL
       OR NEW."resolution_note" IS NOT NULL THEN
        RAISE EXCEPTION 'prompy_report_initial_state' USING ERRCODE = 'check_violation';
    END IF;

    IF char_length(btrim(NEW."details")) < 10 THEN
        RAISE EXCEPTION 'prompy_report_details_required' USING ERRCODE = 'check_violation';
    END IF;

    SELECT p."owner_id",
           (
               NOT EXISTS (
                   SELECT 1 FROM "user" u
                    WHERE u."id" = p."owner_id"
                      AND u."banned"
                      AND (u."ban_expires" IS NULL OR u."ban_expires" > CURRENT_TIMESTAMP)
               )
               AND (
                   (
                       p."visibility" = 'public'
                       AND p."status" = 'published'
                       AND p."published_revision_id" IS NOT NULL
                       AND p."published_at" IS NOT NULL
                   )
                   OR (
                       p."status" = 'archived'
                       AND p."archived_by_staff" = false
                       AND p."access" = 'paid'
                       AND p."published_revision_id" IS NOT NULL
                       AND EXISTS (
                           SELECT 1 FROM "entitlement" e
                            WHERE e."prompt_id" = p."id"
                              AND e."buyer_id" = NEW."reporter_id"
                              AND e."status" = 'active'
                       )
                   )
               )
           )
      INTO owner_id, reportable
      FROM "prompt" p
     WHERE p."id" = NEW."prompt_id"
       FOR SHARE OF p;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'prompy_report_not_allowed' USING ERRCODE = 'check_violation';
    END IF;

    IF owner_id IS NOT DISTINCT FROM NEW."reporter_id" THEN
        RAISE EXCEPTION 'prompy_report_own_prompt' USING ERRCODE = 'check_violation';
    END IF;

    IF reportable IS NOT TRUE THEN
        RAISE EXCEPTION 'prompy_report_not_allowed' USING ERRCODE = 'check_violation';
    END IF;

    RETURN NEW;
END $$;

CREATE TRIGGER "report_guard" BEFORE INSERT ON "report"
    FOR EACH ROW EXECUTE FUNCTION "prompy_report_guard"();

-- 2. A report belongs to one prompt and can never be moved to another.
--    (reporter_id and revision_id remain free to become NULL on ON DELETE SET NULL.)
CREATE TRIGGER "report_prompt_immutable" BEFORE UPDATE OF "prompt_id" ON "report"
    FOR EACH ROW EXECUTE FUNCTION "prompy_parent_immutable"('prompt_id');
