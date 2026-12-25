-- Request a hub: a member asks for a hub that does not exist yet while choosing a hub
-- for a prompt. The member app only files requests (and lists the member's own); the
-- admin website reads the queue through a view and decides through one audited function.
-- The admin role never writes `hub_request` directly.

-- CreateEnum
CREATE TYPE "hub_request_status" AS ENUM ('open', 'accepted', 'declined');

-- CreateTable
CREATE TABLE "hub_request" (
    "id" UUID NOT NULL,
    "requester_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "name_key" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "hub_request_status" NOT NULL DEFAULT 'open',
    "handled_by" TEXT,
    "handled_at" TIMESTAMPTZ(3),
    "resolution_note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "hub_request_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "hub_request_status_created_at_idx" ON "hub_request"("status", "created_at");

-- CreateIndex
CREATE INDEX "hub_request_name_key_idx" ON "hub_request"("name_key");

-- CreateIndex
CREATE UNIQUE INDEX "hub_request_one_open_idx" ON "hub_request"("requester_id", "name_key") WHERE (status = 'open');

-- AddForeignKey
ALTER TABLE "hub_request" ADD CONSTRAINT "hub_request_requester_id_fkey" FOREIGN KEY ("requester_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hub_request" ADD CONSTRAINT "hub_request_handled_by_fkey" FOREIGN KEY ("handled_by") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Checks the database enforces whatever the app does.
ALTER TABLE "hub_request"
    ADD CONSTRAINT "hub_request_name_length" CHECK (char_length("name") BETWEEN 2 AND 60 AND "name" = btrim("name")),
    ADD CONSTRAINT "hub_request_reason_length" CHECK (char_length("reason") BETWEEN 10 AND 500 AND "reason" = btrim("reason")),
    ADD CONSTRAINT "hub_request_note_length" CHECK ("resolution_note" IS NULL OR char_length("resolution_note") BETWEEN 1 AND 500),
    ADD CONSTRAINT "hub_request_handled_state" CHECK (("status" = 'open') = ("handled_at" IS NULL));

-- On insert: tidy the name, derive the repeat-check key, refuse a name that is already a
-- hub, and keep each member to 3 open requests (serialised per member so two requests
-- sent at once cannot both pass).
CREATE FUNCTION "hub_request_guard"() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    NEW."name" := btrim(regexp_replace(NEW."name", '\s+', ' ', 'g'));
    NEW."name_key" := lower(NEW."name");
    NEW."reason" := btrim(NEW."reason");
    IF NEW."status" <> 'open' THEN
        RAISE EXCEPTION 'prompy_hub_request_new_open' USING ERRCODE = 'check_violation';
    END IF;
    IF EXISTS (SELECT 1 FROM "hub" WHERE lower("name") = NEW."name_key") THEN
        RAISE EXCEPTION 'prompy_hub_request_exists' USING ERRCODE = 'check_violation';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('hub_request:' || NEW."requester_id", 0));
    IF (SELECT count(*) FROM "hub_request" WHERE "requester_id" = NEW."requester_id" AND "status" = 'open') >= 3 THEN
        RAISE EXCEPTION 'prompy_hub_request_limit' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER "hub_request_guard_insert" BEFORE INSERT ON "hub_request"
    FOR EACH ROW EXECUTE FUNCTION "hub_request_guard"();

-- A decided request is frozen, and only the decision fields can change.
CREATE FUNCTION "hub_request_frozen"() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    IF OLD."status" <> 'open' THEN
        RAISE EXCEPTION 'prompy_hub_request_frozen' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."requester_id" <> OLD."requester_id" OR NEW."name" <> OLD."name" OR NEW."name_key" <> OLD."name_key" OR NEW."reason" <> OLD."reason" THEN
        RAISE EXCEPTION 'prompy_hub_request_frozen' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER "hub_request_frozen_update" BEFORE UPDATE ON "hub_request"
    FOR EACH ROW EXECUTE FUNCTION "hub_request_frozen"();

-- The queue for the admin website: one row per request, with a handle for the requester
-- (staff only), how many other open requests ask for the same name, and whether a hub of
-- that name exists now.
CREATE VIEW "admin_hub_request_queue" WITH (security_barrier = true) AS
SELECT
    q."id" AS "request_id",
    q."name",
    q."name_key",
    q."reason",
    q."status"::text AS "status",
    q."requester_id",
    rp."handle"::text AS "requester_handle",
    q."created_at",
    q."handled_at",
    q."updated_at",
    q."resolution_note",
    hp."handle"::text AS "handled_by_handle",
    (SELECT count(*) FROM "hub_request" x WHERE x."name_key" = q."name_key" AND x."status" = 'open')::integer AS "same_name_open",
    EXISTS (SELECT 1 FROM "hub" h WHERE lower(h."name") = q."name_key") AS "hub_exists"
FROM "hub_request" q
LEFT JOIN "profile" rp ON rp."user_id" = q."requester_id"
LEFT JOIN "profile" hp ON hp."user_id" = q."handled_by";

-- Accepts or declines one open request. Admins only. Refused as stale when the request is
-- no longer open or changed since the page loaded (`p_expected` is its `updated_at`). A
-- note is required to decline, optional to accept. One audit entry per decision.
CREATE FUNCTION "prompy_admin_resolve_hub_request"(p_actor TEXT, p_request UUID, p_status TEXT, p_note TEXT, p_expected TIMESTAMPTZ)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    r "hub_request";
    v_note TEXT := nullif(btrim(coalesce(p_note, '')), '');
BEGIN
    PERFORM "prompy_admin_check_admin"(p_actor);
    IF p_status NOT IN ('accepted', 'declined') THEN
        RAISE EXCEPTION 'prompy_hub_request_status' USING ERRCODE = 'check_violation';
    END IF;
    IF p_status = 'declined' AND v_note IS NULL THEN
        RAISE EXCEPTION 'prompy_hub_request_note_required' USING ERRCODE = 'check_violation';
    END IF;
    IF v_note IS NOT NULL AND char_length(v_note) > 500 THEN
        RAISE EXCEPTION 'prompy_hub_request_note_too_long' USING ERRCODE = 'check_violation';
    END IF;
    SELECT * INTO r FROM "hub_request" WHERE "id" = p_request FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'prompy_hub_request_not_found' USING ERRCODE = 'no_data_found';
    END IF;
    IF r."status" <> 'open' OR r."updated_at" IS DISTINCT FROM p_expected THEN
        RAISE EXCEPTION 'prompy_hub_request_stale' USING ERRCODE = 'serialization_failure';
    END IF;

    UPDATE "hub_request"
       SET "status" = p_status::"hub_request_status", "handled_by" = p_actor, "handled_at" = CURRENT_TIMESTAMP,
           "resolution_note" = v_note, "updated_at" = CURRENT_TIMESTAMP
     WHERE "id" = p_request;
    INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
    VALUES (p_actor, 'hub_request.resolve', 'hub_request', p_request::text,
            jsonb_build_object('status', p_status, 'name', r."name", 'noteLength', coalesce(char_length(v_note), 0)));
END $$;

REVOKE EXECUTE ON FUNCTION "prompy_admin_resolve_hub_request"(text, uuid, text, text, timestamptz) FROM PUBLIC;
GRANT SELECT ON "admin_hub_request_queue" TO "prompy_admin_site";
GRANT EXECUTE ON FUNCTION "prompy_admin_resolve_hub_request"(text, uuid, text, text, timestamptz) TO "prompy_admin_site";
