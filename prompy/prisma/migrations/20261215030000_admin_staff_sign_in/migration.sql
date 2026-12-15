-- Admin website staff sign-in (issue #42).
--
-- Staff log in to the admin website with their own login (email and password),
-- then an emailed one-time code. The login tables are separate from the member
-- tables, so a member session is never valid on the admin website and the
-- reverse. Each login points at one Prompy account; the role is read from
-- "user"."role" on every request.
--
-- Also adds the `superadmin` role: it is set only by the owner with
-- `npm run auth:set-role`, and only a superadmin can invite staff or change who
-- is a reviewer or an admin (through the audited functions below).
--
-- Part 1 is the Prisma-generated table SQL. Part 2 is what Prisma cannot say:
-- CHECKs, triggers, views, functions and the exact grants for the admin role.

-- ---------------------------------------------------------------------------
-- Part 1: tables
-- ---------------------------------------------------------------------------

-- CreateTable
CREATE TABLE "admin_user" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "email_verified" BOOLEAN NOT NULL DEFAULT true,
    "image" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "two_factor_enabled" BOOLEAN NOT NULL DEFAULT true,
    "prompy_user_id" TEXT NOT NULL,
    "failed_sign_ins" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMPTZ(3),
    "last_sign_in_at" TIMESTAMPTZ(3),
    "disabled_at" TIMESTAMPTZ(3),
    "invited_by" TEXT,

    CONSTRAINT "admin_user_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_session" (
    "id" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "token" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "ip_address" TEXT,
    "user_agent" TEXT,
    "user_id" TEXT NOT NULL,
    "last_seen_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "step_up_at" TIMESTAMPTZ(3),

    CONSTRAINT "admin_session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_account" (
    "id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "provider_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "access_token" TEXT,
    "refresh_token" TEXT,
    "id_token" TEXT,
    "access_token_expires_at" TIMESTAMPTZ(3),
    "refresh_token_expires_at" TIMESTAMPTZ(3),
    "scope" TEXT,
    "password" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "admin_account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_verification" (
    "id" TEXT NOT NULL,
    "identifier" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_verification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_two_factor" (
    "id" TEXT NOT NULL,
    "secret" TEXT NOT NULL,
    "backup_codes" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "verified" BOOLEAN NOT NULL DEFAULT true,
    "failed_verification_count" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMPTZ(3),

    CONSTRAINT "admin_two_factor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_rate_limit" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "last_request" BIGINT NOT NULL,

    CONSTRAINT "admin_rate_limit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_invite" (
    "id" UUID NOT NULL,
    "admin_user_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "used_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_invite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_auth_event" (
    "id" UUID NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "event_type" TEXT NOT NULL,
    "admin_user_id" TEXT,
    "identifier_hash" TEXT,
    "ip_address" TEXT,
    "user_agent" TEXT,
    "reason" TEXT,

    CONSTRAINT "admin_auth_event_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "admin_user_email_key" ON "admin_user"("email");

-- CreateIndex
CREATE UNIQUE INDEX "admin_user_prompy_user_id_key" ON "admin_user"("prompy_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "admin_session_token_key" ON "admin_session"("token");

-- CreateIndex
CREATE INDEX "admin_session_user_id_idx" ON "admin_session"("user_id");

-- CreateIndex
CREATE INDEX "admin_account_user_id_idx" ON "admin_account"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "admin_account_provider_id_account_id_key" ON "admin_account"("provider_id", "account_id");

-- CreateIndex
CREATE INDEX "admin_verification_identifier_idx" ON "admin_verification"("identifier");

-- CreateIndex
CREATE UNIQUE INDEX "admin_two_factor_user_id_key" ON "admin_two_factor"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "admin_rate_limit_key_key" ON "admin_rate_limit"("key");

-- CreateIndex
CREATE UNIQUE INDEX "admin_invite_token_hash_key" ON "admin_invite"("token_hash");

-- CreateIndex
CREATE INDEX "admin_invite_admin_user_id_kind_idx" ON "admin_invite"("admin_user_id", "kind");

-- CreateIndex
CREATE INDEX "admin_auth_event_occurred_at_idx" ON "admin_auth_event"("occurred_at");

-- CreateIndex
CREATE INDEX "admin_auth_event_admin_user_id_occurred_at_idx" ON "admin_auth_event"("admin_user_id", "occurred_at");

-- CreateIndex
CREATE INDEX "admin_auth_event_identifier_hash_occurred_at_idx" ON "admin_auth_event"("identifier_hash", "occurred_at");

-- AddForeignKey
ALTER TABLE "admin_user" ADD CONSTRAINT "admin_user_prompy_user_id_fkey" FOREIGN KEY ("prompy_user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_session" ADD CONSTRAINT "admin_session_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "admin_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_account" ADD CONSTRAINT "admin_account_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "admin_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_two_factor" ADD CONSTRAINT "admin_two_factor_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "admin_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_invite" ADD CONSTRAINT "admin_invite_admin_user_id_fkey" FOREIGN KEY ("admin_user_id") REFERENCES "admin_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_auth_event" ADD CONSTRAINT "admin_auth_event_admin_user_id_fkey" FOREIGN KEY ("admin_user_id") REFERENCES "admin_user"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- Part 2: rules Prisma cannot express
-- ---------------------------------------------------------------------------

-- A staff login always has two-factor on. Without this a bug or a direct write
-- could leave a login that opens a session from the password alone.
ALTER TABLE "admin_user"
    ADD CONSTRAINT "admin_user_two_factor_required" CHECK ("two_factor_enabled"),
    ADD CONSTRAINT "admin_user_email_lower" CHECK ("email" = lower("email")),
    ADD CONSTRAINT "admin_user_failed_sign_ins_check" CHECK ("failed_sign_ins" >= 0);

ALTER TABLE "admin_invite"
    ADD CONSTRAINT "admin_invite_kind_check" CHECK ("kind" IN ('invite', 'reset')),
    ADD CONSTRAINT "admin_invite_token_hash_check" CHECK ("token_hash" ~ '^[0-9a-f]{64}$');

ALTER TABLE "admin_rate_limit"
    ADD CONSTRAINT "admin_rate_limit_count_check" CHECK ("count" >= 0);

ALTER TABLE "admin_auth_event"
    ADD CONSTRAINT "admin_auth_event_type_check" CHECK ("event_type" IN (
        'password_failed', 'password_ok', 'code_sent', 'code_failed', 'sign_in',
        'locked', 'rate_limited', 'sign_out', 'session_refused',
        'invite_issued', 'invite_accepted', 'reset_requested', 'reset_done',
        'step_up_ok', 'step_up_failed')),
    ADD CONSTRAINT "admin_auth_event_reason_check" CHECK (char_length("reason") <= 60),
    ADD CONSTRAINT "admin_auth_event_identifier_check" CHECK ("identifier_hash" IS NULL OR "identifier_hash" ~ '^[0-9a-f]{64}$'),
    ADD CONSTRAINT "admin_auth_event_agent_check" CHECK (char_length("user_agent") <= 300 AND char_length("ip_address") <= 64);

-- The sign-in record is append-only. Only the purge function below, run by the
-- owner, may delete rows (older than the retention period).
CREATE FUNCTION "prompy_admin_auth_event_guard"() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    IF TG_OP = 'DELETE' AND current_setting('prompy.admin_purge', true) = 'on' THEN
        RETURN OLD;
    END IF;
    -- Deleting a login clears the link on its records (ON DELETE SET NULL). That
    -- is the only change allowed, and nothing else in the row may differ.
    IF TG_OP = 'UPDATE' AND NEW."admin_user_id" IS NULL AND OLD."admin_user_id" IS NOT NULL
       AND (NEW."id", NEW."occurred_at", NEW."event_type", NEW."identifier_hash", NEW."ip_address", NEW."user_agent", NEW."reason")
           IS NOT DISTINCT FROM
           (OLD."id", OLD."occurred_at", OLD."event_type", OLD."identifier_hash", OLD."ip_address", OLD."user_agent", OLD."reason") THEN
        RETURN NEW;
    END IF;
    RAISE EXCEPTION 'admin_auth_event is append-only' USING ERRCODE = 'insufficient_privilege';
END $$;

CREATE TRIGGER "admin_auth_event_append_only" BEFORE UPDATE OR DELETE ON "admin_auth_event"
    FOR EACH ROW EXECUTE FUNCTION "prompy_admin_auth_event_guard"();

-- Demoting, banning or re-addressing a Prompy account ends its admin sessions at
-- once. (Every request also re-reads the role, so this is a second lock.)
CREATE FUNCTION "prompy_admin_revoke_on_user_change"() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    IF NEW."role" IS DISTINCT FROM OLD."role"
       OR NEW."banned" IS DISTINCT FROM OLD."banned"
       OR NEW."email" IS DISTINCT FROM OLD."email" THEN
        DELETE FROM "admin_session"
         WHERE "user_id" IN (SELECT a."id" FROM "admin_user" a WHERE a."prompy_user_id" = NEW."id");
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER "user_revoke_admin_sessions" AFTER UPDATE ON "user"
    FOR EACH ROW EXECUTE FUNCTION "prompy_admin_revoke_on_user_change"();

-- ---------------------------------------------------------------------------
-- Role checks. `superadmin` counts as admin everywhere. These replace the
-- versions from the earlier migrations (same names, same search path).
-- ---------------------------------------------------------------------------

-- Staff: an existing, unbanned user whose role includes reviewer, admin or superadmin.
CREATE OR REPLACE FUNCTION "prompy_admin_check_staff"(p_actor TEXT) RETURNS void
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM "user" u
         WHERE u."id" = p_actor
           AND string_to_array(replace(coalesce(u."role", ''), ' ', ''), ',') && ARRAY['reviewer', 'admin', 'superadmin']
           AND NOT (coalesce(u."banned", false)
                    AND (u."ban_expires" IS NULL OR u."ban_expires" > CURRENT_TIMESTAMP))
    ) THEN
        RAISE EXCEPTION 'prompy_admin_not_staff' USING ERRCODE = 'insufficient_privilege';
    END IF;
END $$;

CREATE OR REPLACE FUNCTION "prompy_admin_check_admin"(p_actor TEXT) RETURNS void
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM "user" u
         WHERE u."id" = p_actor
           AND string_to_array(replace(coalesce(u."role", ''), ' ', ''), ',') && ARRAY['admin', 'superadmin']
           AND NOT (coalesce(u."banned", false)
                    AND (u."ban_expires" IS NULL OR u."ban_expires" > CURRENT_TIMESTAMP))
    ) THEN
        RAISE EXCEPTION 'prompy_admin_not_admin' USING ERRCODE = 'insufficient_privilege';
    END IF;
END $$;

CREATE FUNCTION "prompy_admin_check_superadmin"(p_actor TEXT) RETURNS void
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM "user" u
         WHERE u."id" = p_actor
           AND 'superadmin' = ANY (string_to_array(replace(coalesce(u."role", ''), ' ', ''), ','))
           AND NOT (coalesce(u."banned", false)
                    AND (u."ban_expires" IS NULL OR u."ban_expires" > CURRENT_TIMESTAMP))
    ) THEN
        RAISE EXCEPTION 'prompy_admin_not_superadmin' USING ERRCODE = 'insufficient_privilege';
    END IF;
END $$;

-- Review decisions (issue #11): an unbanned admin or superadmin who does not own the prompt.
CREATE OR REPLACE FUNCTION "prompy_review_check_reviewer"(p_reviewer TEXT, p_owner TEXT) RETURNS void
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM "user" u
         WHERE u."id" = p_reviewer
           AND string_to_array(replace(coalesce(u."role", ''), ' ', ''), ',') && ARRAY['admin', 'superadmin']
           AND NOT (coalesce(u."banned", false)
                    AND (u."ban_expires" IS NULL OR u."ban_expires" > CURRENT_TIMESTAMP))
    ) THEN
        RAISE EXCEPTION 'prompy_review_not_staff' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF p_owner IS NOT DISTINCT FROM p_reviewer THEN
        RAISE EXCEPTION 'prompy_review_self' USING ERRCODE = 'insufficient_privilege';
    END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Views for the admin website
-- ---------------------------------------------------------------------------

-- Read on every request: is this login still allowed in? The role comes from
-- the Prompy account, never from the login row.
CREATE VIEW "admin_staff_access" WITH (security_barrier = true) AS
SELECT
    a."id" AS "admin_user_id",
    a."prompy_user_id",
    a."email" AS "login_email",
    u."email" AS "prompy_email",
    u."email_verified" AS "prompy_email_verified",
    coalesce(u."role", 'user') AS "role",
    (coalesce(u."banned", false)
        AND (u."ban_expires" IS NULL OR u."ban_expires" > CURRENT_TIMESTAMP)) AS "is_banned_now",
    a."disabled_at",
    a."two_factor_enabled"
FROM "admin_user" a
JOIN "user" u ON u."id" = a."prompy_user_id";

-- The staff list for the superadmin: who has a login, their role, and whether an
-- invite is still waiting. No password hash.
CREATE VIEW "admin_staff_list" WITH (security_barrier = true) AS
SELECT
    a."id" AS "admin_user_id",
    a."prompy_user_id",
    a."name",
    a."email",
    coalesce(u."role", 'user') AS "role",
    a."disabled_at",
    a."last_sign_in_at",
    a."created_at",
    a."invited_by",
    EXISTS (SELECT 1 FROM "admin_account" c
             WHERE c."user_id" = a."id" AND c."provider_id" = 'credential' AND c."password" IS NOT NULL) AS "has_password",
    (SELECT max(i."expires_at") FROM "admin_invite" i
      WHERE i."admin_user_id" = a."id" AND i."kind" = 'invite'
        AND i."used_at" IS NULL AND i."expires_at" > CURRENT_TIMESTAMP) AS "invite_expires_at"
FROM "admin_user" a
JOIN "user" u ON u."id" = a."prompy_user_id";

-- ---------------------------------------------------------------------------
-- Staff management: superadmin only, audited, one transaction each.
-- ---------------------------------------------------------------------------

-- Gives a Prompy member the reviewer or admin role, creates (or re-opens) their
-- staff login and stores a single-use invite. p_token_hash is the SHA-256 of the
-- token that the site emails; the token itself is never stored. Returns what the
-- site needs to send the email.
CREATE FUNCTION "prompy_admin_invite_staff"(
    p_actor TEXT, p_email TEXT, p_role TEXT, p_token_hash TEXT, p_expires_at TIMESTAMPTZ
) RETURNS TABLE ("out_admin_user_id" TEXT, "out_prompy_user_id" TEXT, "out_user_name" TEXT, "out_user_email" TEXT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_user "user"%ROWTYPE;
    v_admin TEXT;
BEGIN
    PERFORM "prompy_admin_check_superadmin"(p_actor);
    IF p_role NOT IN ('reviewer', 'admin') THEN
        RAISE EXCEPTION 'prompy_admin_bad_role' USING ERRCODE = 'invalid_parameter_value';
    END IF;
    IF p_token_hash !~ '^[0-9a-f]{64}$' OR p_expires_at <= CURRENT_TIMESTAMP
       OR p_expires_at > CURRENT_TIMESTAMP + interval '7 days' THEN
        RAISE EXCEPTION 'prompy_admin_bad_invite' USING ERRCODE = 'invalid_parameter_value';
    END IF;

    SELECT * INTO v_user FROM "user" WHERE lower("email") = lower(trim(p_email)) FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'prompy_admin_user_not_found' USING ERRCODE = 'no_data_found';
    END IF;
    IF NOT v_user."email_verified"
       OR (coalesce(v_user."banned", false) AND (v_user."ban_expires" IS NULL OR v_user."ban_expires" > CURRENT_TIMESTAMP)) THEN
        RAISE EXCEPTION 'prompy_admin_user_not_eligible' USING ERRCODE = 'invalid_parameter_value';
    END IF;
    IF 'superadmin' = ANY (string_to_array(replace(coalesce(v_user."role", ''), ' ', ''), ',')) THEN
        RAISE EXCEPTION 'prompy_admin_superadmin_fixed' USING ERRCODE = 'insufficient_privilege';
    END IF;

    UPDATE "user" SET "role" = p_role, "updated_at" = CURRENT_TIMESTAMP WHERE "id" = v_user."id";

    INSERT INTO "admin_user" ("id", "name", "email", "prompy_user_id", "invited_by", "updated_at")
    VALUES (uuidv7()::text, v_user."name", lower(v_user."email"), v_user."id", p_actor, CURRENT_TIMESTAMP)
    ON CONFLICT ("prompy_user_id") DO UPDATE
        SET "name" = EXCLUDED."name", "email" = EXCLUDED."email", "invited_by" = p_actor,
            "disabled_at" = NULL, "failed_sign_ins" = 0, "locked_until" = NULL,
            "updated_at" = CURRENT_TIMESTAMP
    RETURNING "id" INTO v_admin;

    INSERT INTO "admin_two_factor" ("id", "secret", "backup_codes", "user_id")
    VALUES (uuidv7()::text, 'email-code-only', '[]', v_admin)
    ON CONFLICT ("user_id") DO NOTHING;

    UPDATE "admin_invite" SET "used_at" = CURRENT_TIMESTAMP
     WHERE "admin_user_id" = v_admin AND "kind" = 'invite' AND "used_at" IS NULL;
    INSERT INTO "admin_invite" ("id", "admin_user_id", "kind", "token_hash", "expires_at")
    VALUES (uuidv7(), v_admin, 'invite', p_token_hash, p_expires_at);

    INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
    VALUES (p_actor, 'staff.invite', 'user', v_user."id",
            jsonb_build_object('role', p_role, 'adminUserId', v_admin));

    RETURN QUERY SELECT v_admin, v_user."id", v_user."name", v_user."email";
END $$;

-- Changes a staff member's role between reviewer and admin.
CREATE FUNCTION "prompy_admin_set_staff_role"(p_actor TEXT, p_target TEXT, p_role TEXT) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_old TEXT;
BEGIN
    PERFORM "prompy_admin_check_superadmin"(p_actor);
    IF p_role NOT IN ('reviewer', 'admin') THEN
        RAISE EXCEPTION 'prompy_admin_bad_role' USING ERRCODE = 'invalid_parameter_value';
    END IF;
    SELECT u."role" INTO v_old FROM "user" u
      JOIN "admin_user" a ON a."prompy_user_id" = u."id"
     WHERE u."id" = p_target AND a."disabled_at" IS NULL FOR UPDATE OF u;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'prompy_admin_staff_not_found' USING ERRCODE = 'no_data_found';
    END IF;
    IF 'superadmin' = ANY (string_to_array(replace(coalesce(v_old, ''), ' ', ''), ',')) OR p_target = p_actor THEN
        RAISE EXCEPTION 'prompy_admin_superadmin_fixed' USING ERRCODE = 'insufficient_privilege';
    END IF;
    UPDATE "user" SET "role" = p_role, "updated_at" = CURRENT_TIMESTAMP WHERE "id" = p_target;
    INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
    VALUES (p_actor, 'staff.set_role', 'user', p_target, jsonb_build_object('from', v_old, 'to', p_role));
END $$;

-- Takes a person off the staff: back to an ordinary member, login switched off,
-- sessions and open invites ended.
CREATE FUNCTION "prompy_admin_remove_staff"(p_actor TEXT, p_target TEXT) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_old TEXT;
    v_admin TEXT;
BEGIN
    PERFORM "prompy_admin_check_superadmin"(p_actor);
    SELECT u."role", a."id" INTO v_old, v_admin FROM "user" u
      JOIN "admin_user" a ON a."prompy_user_id" = u."id"
     WHERE u."id" = p_target FOR UPDATE OF u;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'prompy_admin_staff_not_found' USING ERRCODE = 'no_data_found';
    END IF;
    IF 'superadmin' = ANY (string_to_array(replace(coalesce(v_old, ''), ' ', ''), ',')) OR p_target = p_actor THEN
        RAISE EXCEPTION 'prompy_admin_superadmin_fixed' USING ERRCODE = 'insufficient_privilege';
    END IF;
    UPDATE "user" SET "role" = 'user', "updated_at" = CURRENT_TIMESTAMP WHERE "id" = p_target;
    UPDATE "admin_user" SET "disabled_at" = CURRENT_TIMESTAMP, "updated_at" = CURRENT_TIMESTAMP WHERE "id" = v_admin;
    DELETE FROM "admin_session" WHERE "user_id" = v_admin;
    UPDATE "admin_invite" SET "used_at" = CURRENT_TIMESTAMP WHERE "admin_user_id" = v_admin AND "used_at" IS NULL;
    INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
    VALUES (p_actor, 'staff.remove', 'user', p_target, jsonb_build_object('from', v_old));
END $$;

-- Retention (owner only; not granted to the admin role): deletes sign-in records
-- older than p_days days and returns how many.
CREATE FUNCTION "prompy_admin_purge_auth_events"(p_days INTEGER DEFAULT 180) RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_count INTEGER;
BEGIN
    IF p_days < 30 THEN
        RAISE EXCEPTION 'keep at least 30 days' USING ERRCODE = 'invalid_parameter_value';
    END IF;
    PERFORM set_config('prompy.admin_purge', 'on', true);
    DELETE FROM "admin_auth_event" WHERE "occurred_at" < CURRENT_TIMESTAMP - make_interval(days => p_days);
    GET DIAGNOSTICS v_count = ROW_COUNT;
    PERFORM set_config('prompy.admin_purge', 'off', true);
    RETURN v_count;
END $$;

REVOKE EXECUTE ON FUNCTION "prompy_admin_check_superadmin"(text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "prompy_admin_invite_staff"(text, text, text, text, timestamptz) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "prompy_admin_set_staff_role"(text, text, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "prompy_admin_remove_staff"(text, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "prompy_admin_purge_auth_events"(integer) FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- Grants for the admin role: the staff login tables, and nothing of the
-- member or content tables. This is the one place the role may write tables.
-- ---------------------------------------------------------------------------

GRANT SELECT, INSERT, UPDATE ON "admin_user" TO "prompy_admin_site";
GRANT SELECT, INSERT, UPDATE, DELETE ON "admin_session" TO "prompy_admin_site";
GRANT SELECT, INSERT, UPDATE ON "admin_account" TO "prompy_admin_site";
GRANT SELECT, INSERT, UPDATE, DELETE ON "admin_verification" TO "prompy_admin_site";
GRANT SELECT, INSERT, UPDATE ON "admin_two_factor" TO "prompy_admin_site";
GRANT SELECT, INSERT, UPDATE, DELETE ON "admin_rate_limit" TO "prompy_admin_site";
GRANT SELECT, INSERT, UPDATE ON "admin_invite" TO "prompy_admin_site";
GRANT SELECT, INSERT ON "admin_auth_event" TO "prompy_admin_site";

GRANT SELECT ON "admin_staff_access", "admin_staff_list" TO "prompy_admin_site";

GRANT EXECUTE ON FUNCTION
    "prompy_admin_invite_staff"(text, text, text, text, timestamptz),
    "prompy_admin_set_staff_role"(text, text, text),
    "prompy_admin_remove_staff"(text, text)
TO "prompy_admin_site";
