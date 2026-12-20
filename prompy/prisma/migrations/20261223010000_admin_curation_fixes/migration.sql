-- Fixes after review of PR 128 (curation). Applied after 20261223000000_admin_curation.
--
-- 1. Saving edits and deciding now happen in ONE transaction (`prompy_curation_edit` takes the
--    decision), so an admin publishing at the same moment cannot publish edits that came with a
--    Reject or "second glance".
-- 2. The duplicate hash trims after collapsing whitespace, like the app's own check (a vertical tab
--    at the start no longer makes a copy look different). Stored hashes are recomputed.
-- 3. Attribution is never cut: a prompt whose credit, source and link do not fit in 300 characters
--    is refused with that reason instead of being published with the source missing.
-- 4. A prompt that failed to publish is tried again after the ones not yet tried, so a few bad ones
--    cannot block the next batch for ever.

CREATE OR REPLACE FUNCTION "prompy_curation_hash"(p_body TEXT) RETURNS TEXT
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT encode(sha256(convert_to(lower(btrim(regexp_replace(p_body, '\s+', ' ', 'g'), ' ')), 'UTF8')), 'hex')
$$;
UPDATE "curation_item" SET "content_hash" = "prompy_curation_hash"("body");

-- The decision itself, for a row the caller has already locked and checked.
CREATE FUNCTION "prompy_curation_apply"(p_actor TEXT, p_item UUID, p_decision TEXT, p_note TEXT) RETURNS void
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
    i "curation_item";
    v_note TEXT := nullif(btrim(coalesce(p_note, '')), '');
BEGIN
    IF p_decision NOT IN ('accepted', 'rejected', 'second_look', 'pending') THEN
        RAISE EXCEPTION 'prompy_curation_decision' USING ERRCODE = 'check_violation';
    END IF;
    IF v_note IS NOT NULL AND char_length(v_note) > 500 THEN
        RAISE EXCEPTION 'prompy_curation_note_too_long' USING ERRCODE = 'check_violation';
    END IF;
    SELECT * INTO i FROM "curation_item" WHERE "id" = p_item;
    IF p_decision = 'accepted' AND (
        i."hub_id" IS NULL OR btrim(i."about") = ''
        OR NOT EXISTS (SELECT 1 FROM "hub" WHERE "id" = i."hub_id" AND "is_active")
    ) THEN
        RAISE EXCEPTION 'prompy_curation_incomplete' USING ERRCODE = 'check_violation';
    END IF;

    UPDATE "curation_item" SET
        "status" = p_decision, "decided_by" = CASE WHEN p_decision = 'pending' THEN NULL ELSE p_actor END,
        "decided_at" = CASE WHEN p_decision = 'pending' THEN NULL ELSE CURRENT_TIMESTAMP END,
        "decision_note" = CASE WHEN p_decision = 'pending' THEN NULL ELSE v_note END,
        "publish_error" = NULL, "updated_at" = clock_timestamp()
     WHERE "id" = p_item;

    INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
    VALUES (p_actor, 'curation.decide', 'curation_item', p_item::text,
            jsonb_build_object('decision', p_decision, 'from', i."status", 'title', i."title"));
END $$;

CREATE OR REPLACE FUNCTION "prompy_curation_decide"(p_actor TEXT, p_item UUID, p_decision TEXT, p_note TEXT, p_expected TIMESTAMPTZ)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    i "curation_item";
BEGIN
    PERFORM "prompy_admin_check_staff"(p_actor);
    SELECT * INTO i FROM "curation_item" WHERE "id" = p_item FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'prompy_curation_not_found' USING ERRCODE = 'no_data_found';
    END IF;
    IF i."status" = 'published' OR i."updated_at" IS DISTINCT FROM p_expected THEN
        RAISE EXCEPTION 'prompy_curation_stale' USING ERRCODE = 'serialization_failure';
    END IF;
    PERFORM "prompy_curation_apply"(p_actor, p_item, p_decision, p_note);
    RETURN p_decision;
END $$;

-- Saves the edits and, when p_decision is given, decides in the same transaction and under the same
-- row lock. Returns the version time after everything.
DROP FUNCTION "prompy_curation_edit"(text, uuid, timestamptz, text, text, text, text, text, uuid, text, text, text, text, text, text, jsonb, jsonb);
CREATE FUNCTION "prompy_curation_edit"(
    p_actor TEXT, p_item UUID, p_expected TIMESTAMPTZ,
    p_title TEXT, p_about TEXT, p_body TEXT, p_example_input TEXT, p_example_output TEXT,
    p_hub UUID, p_language TEXT, p_best_model TEXT, p_usage TEXT, p_requirements TEXT, p_limitations TEXT,
    p_credit TEXT, p_tags JSONB, p_ai_tools JSONB, p_decision TEXT DEFAULT NULL, p_note TEXT DEFAULT NULL
) RETURNS TIMESTAMPTZ
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    i "curation_item";
    v_updated TIMESTAMPTZ;
BEGIN
    PERFORM "prompy_admin_check_staff"(p_actor);
    SELECT * INTO i FROM "curation_item" WHERE "id" = p_item FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'prompy_curation_not_found' USING ERRCODE = 'no_data_found';
    END IF;
    IF i."status" IN ('published', 'rejected') OR i."updated_at" IS DISTINCT FROM p_expected THEN
        RAISE EXCEPTION 'prompy_curation_stale' USING ERRCODE = 'serialization_failure';
    END IF;
    IF p_hub IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "hub" WHERE "id" = p_hub AND "is_active") THEN
        RAISE EXCEPTION 'prompy_curation_hub' USING ERRCODE = 'check_violation';
    END IF;
    IF btrim(p_title) = '' OR btrim(p_body) = '' THEN
        RAISE EXCEPTION 'prompy_curation_incomplete' USING ERRCODE = 'check_violation';
    END IF;

    UPDATE "curation_item" SET
        "title" = btrim(p_title), "about" = btrim(coalesce(p_about, '')), "body" = p_body,
        "example_input" = nullif(btrim(coalesce(p_example_input, '')), ''),
        "example_output" = nullif(btrim(coalesce(p_example_output, '')), ''),
        "hub_id" = p_hub, "language" = p_language, "best_model" = nullif(btrim(coalesce(p_best_model, '')), ''),
        "usage_instructions" = btrim(coalesce(p_usage, '')), "requirements" = btrim(coalesce(p_requirements, '')),
        "limitations" = btrim(coalesce(p_limitations, '')), "credit" = nullif(btrim(coalesce(p_credit, '')), ''),
        "tags" = p_tags, "ai_tools" = p_ai_tools, "content_hash" = "prompy_curation_hash"(p_body),
        "publish_error" = NULL, "updated_at" = clock_timestamp()
     WHERE "id" = p_item;

    INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
    VALUES (p_actor, 'curation.edit', 'curation_item', p_item::text, jsonb_build_object('title', btrim(p_title), 'status', i."status"));

    IF p_decision IS NOT NULL THEN
        PERFORM "prompy_curation_apply"(p_actor, p_item, p_decision, p_note);
    END IF;
    SELECT "updated_at" INTO v_updated FROM "curation_item" WHERE "id" = p_item;
    RETURN v_updated;
END $$;

CREATE OR REPLACE FUNCTION "prompy_curation_publish_one"(p_actor TEXT, p_owner TEXT, p_item UUID) RETURNS UUID
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
    i "curation_item";
    v_prompt UUID := uuidv7();
    v_revision UUID := uuidv7();
    v_slug TEXT;
    v_hash TEXT;
    v_attribution TEXT;
    t RECORD;
    v_tag "tag";
BEGIN
    SELECT * INTO i FROM "curation_item" WHERE "id" = p_item;
    v_hash := "prompy_curation_hash"(i."body");
    IF i."hub_id" IS NULL OR NOT EXISTS (SELECT 1 FROM "hub" WHERE "id" = i."hub_id" AND "is_active") THEN
        RAISE EXCEPTION 'prompy_curation_incomplete: choose an active hub' USING ERRCODE = 'check_violation';
    END IF;
    IF btrim(i."about") = '' THEN
        RAISE EXCEPTION 'prompy_curation_incomplete: add an about text' USING ERRCODE = 'check_violation';
    END IF;
    IF EXISTS (SELECT 1 FROM "prompt_revision" WHERE "content_hash" = v_hash) THEN
        RAISE EXCEPTION 'prompy_curation_duplicate: a prompt with the same text already exists' USING ERRCODE = 'unique_violation';
    END IF;

    v_slug := btrim(left(btrim(regexp_replace(lower(i."title"), '[^a-z0-9]+', '-', 'g'), '-'), 60), '-');
    v_slug := coalesce(nullif(v_slug, ''), 'prompt') || '-' || substr(md5(random()::text || clock_timestamp()::text), 1, 6);
    -- The source, licence and link must all be shown, so a value that does not fit is refused, never cut.
    v_attribution := concat_ws(' · ', i."credit",
        i."source_name" || ' (' || "prompy_curation_license_label"(i."license") || ' licence)', i."source_url");
    IF char_length(v_attribution) > 300 THEN
        RAISE EXCEPTION 'prompy_curation_attribution: the credit, source and link together are longer than 300 characters; shorten the credit' USING ERRCODE = 'check_violation';
    END IF;

    INSERT INTO "prompt" ("id", "slug", "owner_id", "updated_at") VALUES (v_prompt, v_slug, p_owner, CURRENT_TIMESTAMP);
    INSERT INTO "prompt_revision" ("id", "prompt_id", "version", "author_id", "title", "summary", "hub_id", "language",
                                   "requirements", "usage_instructions", "limitations", "attribution", "best_model",
                                   "placeholders", "content_hash", "updated_at")
    VALUES (v_revision, v_prompt, 1, p_owner, i."title", i."about", i."hub_id", i."language",
            i."requirements", i."usage_instructions", i."limitations", v_attribution, i."best_model",
            "prompy_curation_placeholders"(i."body"), v_hash, CURRENT_TIMESTAMP);
    INSERT INTO "prompt_revision_body" ("revision_id", "body") VALUES (v_revision, i."body");
    IF i."example_output" IS NOT NULL THEN
        INSERT INTO "example" ("id", "revision_id", "position", "sample_input", "output")
        VALUES (uuidv7(), v_revision, 0, i."example_input", i."example_output");
    END IF;

    -- Tags are shared rows keyed by slug. An existing tag is reused only as the same kind of thing.
    FOR t IN
        SELECT e ->> 'name' AS name, e ->> 'slug' AS slug, 'topic'::tag_kind AS kind FROM jsonb_array_elements(i."tags") e
        UNION ALL
        SELECT e ->> 'name', e ->> 'slug', 'ai_tool'::tag_kind FROM jsonb_array_elements(i."ai_tools") e
    LOOP
        INSERT INTO "tag" ("id", "slug", "name", "kind") VALUES (uuidv7(), t.slug, t.name, t.kind) ON CONFLICT ("slug") DO NOTHING;
        SELECT * INTO v_tag FROM "tag" WHERE "slug" = t.slug;
        IF (v_tag."kind" = 'ai_tool') <> (t.kind = 'ai_tool')
           OR (v_tag."slug" ~ '^u-[0-9a-f]{8}$' AND lower(v_tag."name") <> lower(t.name)) THEN
            RAISE EXCEPTION 'prompy_curation_tag_clash: the tag "%" clashes with an existing tag', t.name USING ERRCODE = 'check_violation';
        END IF;
        INSERT INTO "revision_tag" ("revision_id", "tag_id") VALUES (v_revision, v_tag."id") ON CONFLICT DO NOTHING;
    END LOOP;

    -- The owner's moves: submit it, listed publicly. Then the normal approval publishes it.
    UPDATE "prompt_revision" SET "state" = 'submitted', "submitted_at" = CURRENT_TIMESTAMP, "updated_at" = CURRENT_TIMESTAMP
     WHERE "id" = v_revision;
    UPDATE "prompt" SET "status" = 'submitted', "visibility" = 'public', "updated_at" = CURRENT_TIMESTAMP WHERE "id" = v_prompt;
    PERFORM "prompy_review_approve"(v_revision, p_actor, 'Curated from ' || i."source_name");
    RETURN v_prompt;
END $$;

CREATE OR REPLACE FUNCTION "prompy_curation_publish"(p_actor TEXT, p_owner TEXT, p_limit INTEGER DEFAULT 50) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    r RECORD;
    v_prompt UUID;
    v_done INTEGER := 0;
    v_failed INTEGER := 0;
BEGIN
    PERFORM "prompy_curation_check_admin"(p_actor);
    IF p_limit IS NULL OR p_limit < 1 OR p_limit > 200 THEN
        RAISE EXCEPTION 'prompy_curation_decision' USING ERRCODE = 'check_violation';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM "admin_curation_publisher" WHERE "user_id" = p_owner) THEN
        RAISE EXCEPTION 'prompy_curation_owner' USING ERRCODE = 'check_violation';
    END IF;

    FOR r IN
        SELECT "id" FROM "curation_item" WHERE "status" = 'accepted'
         ORDER BY ("publish_error" IS NOT NULL), "decided_at", "id" LIMIT p_limit FOR UPDATE SKIP LOCKED
    LOOP
        BEGIN
            v_prompt := "prompy_curation_publish_one"(p_actor, p_owner, r."id");
            UPDATE "curation_item" SET "status" = 'published', "published_prompt_id" = v_prompt,
                   "published_at" = CURRENT_TIMESTAMP, "publish_error" = NULL, "updated_at" = clock_timestamp()
             WHERE "id" = r."id";
            v_done := v_done + 1;
        EXCEPTION WHEN OTHERS THEN
            UPDATE "curation_item" SET "publish_error" = left(SQLERRM, 300), "updated_at" = clock_timestamp()
             WHERE "id" = r."id";
            v_failed := v_failed + 1;
        END;
    END LOOP;

    INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
    VALUES (p_actor, 'curation.publish', 'user', p_owner, jsonb_build_object('published', v_done, 'failed', v_failed));
    RETURN jsonb_build_object('published', v_done, 'failed', v_failed);
END $$;

REVOKE EXECUTE ON FUNCTION "prompy_curation_apply"(text, uuid, text, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "prompy_curation_edit"(text, uuid, timestamptz, text, text, text, text, text, uuid, text, text, text, text, text, text, jsonb, jsonb, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "prompy_curation_edit"(text, uuid, timestamptz, text, text, text, text, text, uuid, text, text, text, text, text, text, jsonb, jsonb, text, text) TO "prompy_admin_site";
