-- Review fix for migration 20261224010000_platform_settings (issue #136, PR review).
--
-- `updated_at` is the version token a Settings form carries. It has millisecond precision, so two
-- edits in the same millisecond could get the same value and a stale form could overwrite the
-- first edit. Each successful edit now gets a time strictly later than the row's previous one.
-- The function body is otherwise unchanged.
CREATE OR REPLACE FUNCTION "prompy_admin_setting_set"(p_actor TEXT, p_key TEXT, p_value INTEGER, p_expected TIMESTAMPTZ)
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    s "platform_setting";
    v_updated TIMESTAMPTZ;
BEGIN
    PERFORM "prompy_admin_check_admin"(p_actor);
    SELECT * INTO s FROM "platform_setting" WHERE "key" = p_key FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'prompy_setting_not_found' USING ERRCODE = 'no_data_found';
    END IF;
    IF s."updated_at" IS DISTINCT FROM p_expected THEN
        RAISE EXCEPTION 'prompy_setting_changed' USING ERRCODE = 'serialization_failure';
    END IF;
    IF p_value IS NOT NULL AND (p_value < s."min_value" OR p_value > s."max_value") THEN
        RAISE EXCEPTION 'prompy_setting_range' USING ERRCODE = 'check_violation';
    END IF;
    -- Saving what is already stored changes nothing and leaves no audit entry.
    IF p_value IS NOT DISTINCT FROM s."value" THEN
        RETURN s."updated_at";
    END IF;

    UPDATE "platform_setting"
       SET "value" = p_value,
           "updated_at" = GREATEST(date_trunc('milliseconds', clock_timestamp()), s."updated_at" + interval '1 millisecond'),
           "updated_by" = p_actor
     WHERE "key" = p_key
    RETURNING "updated_at" INTO v_updated;

    INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
    VALUES (p_actor, 'setting.update', 'platform_setting', p_key,
            jsonb_build_object('label', s."label", 'before', coalesce(s."value", s."default_value"),
                               'after', coalesce(p_value, s."default_value"), 'reset', p_value IS NULL));
    RETURN v_updated;
END $$;
