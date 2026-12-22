-- Platform settings (issue #136): the limits an admin can change from the admin website.
--
-- One row per setting. `value` is NULL while the setting is left at its built-in default, so a new
-- default shipped in code reaches everyone who never changed it. Every row also carries its allowed
-- range (CHECKs below), so neither a typo in the admin site nor a bad call can store a number
-- outside it. The member app reads the table (with a short cache) and falls back to the built-in
-- default if a row is missing; it never writes here. Only `prompy_admin_setting_set` writes, and
-- it checks the actor is an unbanned admin or superadmin, refuses a stale or out-of-range change,
-- and writes an audit entry (action `setting.update`).

CREATE TABLE "platform_setting" (
    "key"           TEXT         NOT NULL,
    "area"          TEXT         NOT NULL,
    "label"         TEXT         NOT NULL,
    "description"   TEXT         NOT NULL,
    "unit"          TEXT         NOT NULL,
    "value"         INTEGER,
    "default_value" INTEGER      NOT NULL,
    "min_value"     INTEGER      NOT NULL,
    "max_value"     INTEGER      NOT NULL,
    "sort_order"    INTEGER      NOT NULL DEFAULT 0,
    "updated_at"    TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by"    TEXT,

    CONSTRAINT "platform_setting_pkey" PRIMARY KEY ("key"),
    CONSTRAINT "platform_setting_key_format" CHECK ("key" ~ '^[a-z][a-z0-9_]{2,59}$'),
    CONSTRAINT "platform_setting_range" CHECK (0 <= "min_value" AND "min_value" <= "default_value" AND "default_value" <= "max_value"),
    CONSTRAINT "platform_setting_value_range" CHECK ("value" IS NULL OR ("value" >= "min_value" AND "value" <= "max_value")),
    CONSTRAINT "platform_setting_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- The built-in numbers match the constants the member app shipped with (lib/settings/definitions.ts
-- repeats them, and a unit test fails if the two differ).
INSERT INTO "platform_setting" ("key", "area", "label", "description", "unit", "default_value", "min_value", "max_value", "sort_order") VALUES
    ('submissions_per_day', 'Publishing', 'Submissions per day',
     'How many times one creator can send a prompt for review in a day. A resubmission counts as a submission.',
     'per creator per day', 20, 1, 200, 10),
    ('waiting_in_review', 'Publishing', 'Prompts waiting for review at once',
     'How many of one creator''s prompts can wait for a decision at the same time.',
     'per creator', 10, 1, 100, 20),
    ('drafts_per_account', 'Publishing', 'Drafts per account',
     'How many drafts and private prompts one account can hold.',
     'per account', 100, 5, 1000, 30),
    ('paid_min_stars', 'Paid prompts', 'Stars needed to sell',
     'Stars from other people a creator needs before publishing a paid prompt. A creator who meets this or the approved-prompts number below may sell.',
     'stars', 50, 0, 100000, 40),
    ('paid_min_prompts', 'Paid prompts', 'Approved prompts needed to sell',
     'Approved free prompts a creator needs before publishing a paid prompt (the other way to qualify).',
     'prompts', 5, 0, 10000, 50),
    ('reports_per_day', 'Reports and stars', 'Reports per person per day',
     'How many prompt reports one person can send in 24 hours, counted from their first.',
     'per person per day', 10, 1, 100, 60),
    ('reports_per_prompt_per_day', 'Reports and stars', 'Reports per person per prompt per day',
     'How many times one person can report the same prompt in 24 hours.',
     'per person per day', 2, 1, 20, 70),
    ('star_changes_per_minute', 'Reports and stars', 'Star changes per minute',
     'How many times one person can star or unstar in a minute.',
     'per person per minute', 60, 5, 600, 80);

-- What the admin website reads: the rows with the name of whoever last changed one.
CREATE VIEW "admin_platform_setting" WITH (security_barrier = true) AS
SELECT
    s."key", s."area", s."label", s."description", s."unit", s."value" AS "custom_value", s."default_value",
    s."min_value", s."max_value", s."sort_order", s."updated_at",
    p."handle"::text AS "updated_by_handle"
FROM "platform_setting" s
LEFT JOIN "profile" p ON p."user_id" = s."updated_by";

-- Recent changes, newest first, from the audit log.
CREATE VIEW "admin_platform_setting_history" WITH (security_barrier = true) AS
SELECT
    a."id", a."created_at", a."target_id" AS "key",
    a."data"->>'label' AS "label",
    (a."data"->>'before')::integer AS "before_value",
    (a."data"->>'after')::integer AS "after_value",
    p."handle"::text AS "actor_handle"
FROM "audit_log" a
LEFT JOIN "profile" p ON p."user_id" = a."actor_id"
WHERE a."action" = 'setting.update';

-- Sets one setting (p_value NULL puts it back to the built-in default). `p_expected` is the
-- `updated_at` the page showed: if the row changed since, nothing is written.
CREATE FUNCTION "prompy_admin_setting_set"(p_actor TEXT, p_key TEXT, p_value INTEGER, p_expected TIMESTAMPTZ)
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
       SET "value" = p_value, "updated_at" = clock_timestamp(), "updated_by" = p_actor
     WHERE "key" = p_key
    RETURNING "updated_at" INTO v_updated;

    INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
    VALUES (p_actor, 'setting.update', 'platform_setting', p_key,
            jsonb_build_object('label', s."label", 'before', coalesce(s."value", s."default_value"),
                               'after', coalesce(p_value, s."default_value"), 'reset', p_value IS NULL));
    RETURN v_updated;
END $$;

REVOKE EXECUTE ON FUNCTION "prompy_admin_setting_set"(text, text, integer, timestamptz) FROM PUBLIC;
GRANT SELECT ON "admin_platform_setting", "admin_platform_setting_history" TO "prompy_admin_site";
GRANT EXECUTE ON FUNCTION "prompy_admin_setting_set"(text, text, integer, timestamptz) TO "prompy_admin_site";
