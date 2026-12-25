-- Review fixes for 20261226000000_hub_requests (PR review).
--
-- 1. An existing hub name with extra inner spaces ("Home  Cooking") was not matched by the
--    "already a hub" check, which compared the lower-cased name as stored. Compare names with
--    the same tidy-up the request gets (one space between words, trimmed, lower-cased), in the
--    insert trigger and in the admin view's `hub_exists`.
-- 2. Deleting a user who handled a request made the foreign key's "set handled_by to NULL"
--    update hit the freeze trigger. Allow exactly that change on a decided request and nothing else.

CREATE OR REPLACE FUNCTION "hub_request_guard"() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    NEW."name" := btrim(regexp_replace(NEW."name", '\s+', ' ', 'g'));
    NEW."name_key" := lower(NEW."name");
    NEW."reason" := btrim(NEW."reason");
    IF NEW."status" <> 'open' THEN
        RAISE EXCEPTION 'prompy_hub_request_new_open' USING ERRCODE = 'check_violation';
    END IF;
    IF EXISTS (SELECT 1 FROM "hub" WHERE lower(btrim(regexp_replace("name", '\s+', ' ', 'g'))) = NEW."name_key") THEN
        RAISE EXCEPTION 'prompy_hub_request_exists' USING ERRCODE = 'check_violation';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('hub_request:' || NEW."requester_id", 0));
    IF (SELECT count(*) FROM "hub_request" WHERE "requester_id" = NEW."requester_id" AND "status" = 'open') >= 3 THEN
        RAISE EXCEPTION 'prompy_hub_request_limit' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION "hub_request_frozen"() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    IF OLD."status" <> 'open' THEN
        -- The only change a decided request accepts: its handler's account was removed.
        IF OLD."handled_by" IS NOT NULL AND NEW."handled_by" IS NULL
           AND NEW."id" = OLD."id" AND NEW."requester_id" = OLD."requester_id" AND NEW."name" = OLD."name"
           AND NEW."name_key" = OLD."name_key" AND NEW."reason" = OLD."reason" AND NEW."status" = OLD."status"
           AND NEW."handled_at" IS NOT DISTINCT FROM OLD."handled_at"
           AND NEW."resolution_note" IS NOT DISTINCT FROM OLD."resolution_note"
           AND NEW."created_at" = OLD."created_at" AND NEW."updated_at" = OLD."updated_at" THEN
            RETURN NEW;
        END IF;
        RAISE EXCEPTION 'prompy_hub_request_frozen' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."requester_id" <> OLD."requester_id" OR NEW."name" <> OLD."name" OR NEW."name_key" <> OLD."name_key" OR NEW."reason" <> OLD."reason" THEN
        RAISE EXCEPTION 'prompy_hub_request_frozen' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;

-- Same columns and grants as before; only `hub_exists` compares tidied names.
CREATE OR REPLACE VIEW "admin_hub_request_queue" WITH (security_barrier = true) AS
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
    EXISTS (SELECT 1 FROM "hub" h WHERE lower(btrim(regexp_replace(h."name", '\s+', ' ', 'g'))) = q."name_key") AS "hub_exists"
FROM "hub_request" q
LEFT JOIN "profile" rp ON rp."user_id" = q."requester_id"
LEFT JOIN "profile" hp ON hp."user_id" = q."handled_by";
