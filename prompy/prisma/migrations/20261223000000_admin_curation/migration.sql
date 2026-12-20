-- Curation: prompts collected from open-licence sources, reviewed one at a time in the admin
-- website, then published to Prompy in one step.
--
-- Nothing here is public. `curation_item` holds a candidate until an admin publishes it; the
-- admin website's database role can only read the views below and run the functions below, like
-- everything else it does (docs/admin-database.md). Publishing creates a normal prompt owned by
-- an official account and approves it through the existing `prompy_review_approve`, so the
-- review decision, the audit entry and the search refresh work exactly as for any other prompt.

CREATE TABLE "curation_item" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    -- Where it came from, so every published prompt can credit its source and licence.
    "source_name" TEXT NOT NULL,
    "source_url" TEXT,
    "external_id" TEXT,
    "license" TEXT NOT NULL,
    "credit" TEXT,
    "title" TEXT NOT NULL,
    "about" TEXT NOT NULL DEFAULT '',
    "body" TEXT NOT NULL,
    "example_input" TEXT,
    "example_output" TEXT,
    "hub_id" UUID,
    "language" TEXT NOT NULL DEFAULT 'en',
    "best_model" TEXT,
    "usage_instructions" TEXT NOT NULL DEFAULT '',
    "requirements" TEXT NOT NULL DEFAULT '',
    "limitations" TEXT NOT NULL DEFAULT '',
    "tags" JSONB NOT NULL DEFAULT '[]',
    "ai_tools" JSONB NOT NULL DEFAULT '[]',
    "content_hash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "decided_by" TEXT,
    "decided_at" TIMESTAMPTZ(3),
    "decision_note" TEXT,
    "publish_error" TEXT,
    "published_prompt_id" UUID,
    "published_at" TIMESTAMPTZ(3),
    "imported_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "curation_item_pkey" PRIMARY KEY ("id")
);

-- A list of {name, slug} tags, at most eight, in the same shape the editor stores.
CREATE FUNCTION "prompy_curation_tags_valid"(p JSONB) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN jsonb_typeof(p) = 'array' THEN
        jsonb_array_length(p) <= 8
        AND NOT EXISTS (
            SELECT 1 FROM jsonb_array_elements(p) e
             WHERE jsonb_typeof(e) <> 'object'
                OR jsonb_typeof(e -> 'name') IS DISTINCT FROM 'string'
                OR jsonb_typeof(e -> 'slug') IS DISTINCT FROM 'string'
                OR char_length(e ->> 'name') NOT BETWEEN 1 AND 40
                OR (e ->> 'name') <> btrim(e ->> 'name')
                OR (e ->> 'slug') !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
                OR char_length(e ->> 'slug') > 80
        )
    ELSE false END
$$;

ALTER TABLE "curation_item"
    ADD CONSTRAINT "curation_item_status_valid" CHECK ("status" IN ('pending', 'accepted', 'rejected', 'second_look', 'published')),
    -- Only licences that allow commercial reuse with credit. The importer applies the same list.
    ADD CONSTRAINT "curation_item_license_allowed" CHECK ("license" IN ('cc0-1.0', 'mit', 'apache-2.0', 'bsd-2-clause', 'bsd-3-clause', 'cc-by-4.0')),
    ADD CONSTRAINT "curation_item_source_name_length" CHECK (char_length("source_name") BETWEEN 1 AND 80),
    ADD CONSTRAINT "curation_item_source_url_https" CHECK ("source_url" IS NULL OR ("source_url" ~ '^https://[^\s/?#]+' AND char_length("source_url") <= 2048)),
    ADD CONSTRAINT "curation_item_credit_length" CHECK ("credit" IS NULL OR char_length("credit") <= 300),
    ADD CONSTRAINT "curation_item_title_length" CHECK (char_length("title") BETWEEN 1 AND 120),
    ADD CONSTRAINT "curation_item_about_length" CHECK (char_length("about") <= 300),
    ADD CONSTRAINT "curation_item_body_length" CHECK (char_length("body") BETWEEN 1 AND 20000),
    ADD CONSTRAINT "curation_item_example_length" CHECK (
        ("example_input" IS NULL OR char_length("example_input") <= 8000)
        AND ("example_output" IS NULL OR char_length("example_output") <= 8000)
    ),
    ADD CONSTRAINT "curation_item_language_format" CHECK ("language" ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$' AND char_length("language") <= 12),
    ADD CONSTRAINT "curation_item_best_model_length" CHECK ("best_model" IS NULL OR char_length("best_model") BETWEEN 1 AND 60),
    ADD CONSTRAINT "curation_item_long_text_length" CHECK (
        char_length("usage_instructions") <= 2000 AND char_length("requirements") <= 2000 AND char_length("limitations") <= 2000
    ),
    ADD CONSTRAINT "curation_item_tags_valid" CHECK ("prompy_curation_tags_valid"("tags") AND "prompy_curation_tags_valid"("ai_tools")),
    ADD CONSTRAINT "curation_item_note_length" CHECK ("decision_note" IS NULL OR char_length("decision_note") <= 500),
    ADD CONSTRAINT "curation_item_publish_error_length" CHECK ("publish_error" IS NULL OR char_length("publish_error") <= 300),
    ADD CONSTRAINT "curation_item_published_has_time" CHECK ("status" <> 'published' OR "published_at" IS NOT NULL);

CREATE UNIQUE INDEX "curation_item_content_hash_key" ON "curation_item" ("content_hash");
CREATE UNIQUE INDEX "curation_item_source_name_external_id_key" ON "curation_item" ("source_name", "external_id");
CREATE INDEX "curation_item_status_imported_at_id_idx" ON "curation_item" ("status", "imported_at", "id");
CREATE INDEX "curation_item_hub_id_idx" ON "curation_item" ("hub_id");
CREATE INDEX "curation_item_published_prompt_id_idx" ON "curation_item" ("published_prompt_id");

ALTER TABLE "curation_item"
    ADD CONSTRAINT "curation_item_hub_id_fkey" FOREIGN KEY ("hub_id") REFERENCES "hub"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    ADD CONSTRAINT "curation_item_published_prompt_id_fkey" FOREIGN KEY ("published_prompt_id") REFERENCES "prompt"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- The same text identical prompts share as the app's duplicate check: line endings, case and
-- spacing ignored.
CREATE FUNCTION "prompy_curation_hash"(p_body TEXT) RETURNS TEXT
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT encode(sha256(convert_to(
        lower(regexp_replace(btrim(replace(p_body, E'\r\n', E'\n'), E' \t\r\n\f'), '\s+', ' ', 'g')), 'UTF8')), 'hex')
$$;

-- {placeholder} names in order of first use, as the editor stores them.
CREATE FUNCTION "prompy_curation_placeholders"(p_body TEXT) RETURNS JSONB
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT coalesce(jsonb_agg(jsonb_build_object('key', s.k, 'label', replace(s.k, '_', ' ')) ORDER BY s.first_at), '[]'::jsonb)
      FROM (
          SELECT t.m[1] AS k, min(t.ord) AS first_at
            FROM regexp_matches(p_body, '\{([A-Za-z][A-Za-z0-9_]{0,39})\}', 'g') WITH ORDINALITY AS t(m, ord)
           GROUP BY t.m[1]
      ) s
$$;

CREATE FUNCTION "prompy_curation_license_label"(p_license TEXT) RETURNS TEXT
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE p_license
        WHEN 'cc0-1.0' THEN 'CC0 1.0'
        WHEN 'mit' THEN 'MIT'
        WHEN 'apache-2.0' THEN 'Apache 2.0'
        WHEN 'bsd-2-clause' THEN 'BSD 2-Clause'
        WHEN 'bsd-3-clause' THEN 'BSD 3-Clause'
        WHEN 'cc-by-4.0' THEN 'CC BY 4.0'
        ELSE p_license END
$$;

-- An admin or the superadmin, not banned: the people who may publish a batch.
CREATE FUNCTION "prompy_curation_check_admin"(p_actor TEXT) RETURNS void
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    PERFORM "prompy_admin_check_staff"(p_actor);
    IF NOT "prompy_staff_may_decide_own"(p_actor) THEN
        RAISE EXCEPTION 'prompy_curation_not_admin' USING ERRCODE = 'insufficient_privilege';
    END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Views the admin website reads
-- ---------------------------------------------------------------------------

-- The text here comes from open-licence sources, not from Prompy's creators, so (unlike a
-- creator's prompt) the reviewers read it straight from the view. The column is named
-- prompt_text so the "no body column" rule for creator content still holds.
CREATE VIEW "admin_curation_item" WITH (security_barrier = true) AS
SELECT c."id", c."source_name", c."source_url", c."external_id", c."license", c."credit", c."title", c."about",
       c."body" AS "prompt_text", c."example_input", c."example_output", c."hub_id", h."name" AS "hub_name",
       c."language", c."best_model", c."usage_instructions", c."requirements", c."limitations", c."tags", c."ai_tools",
       c."status", c."decided_by", pr."handle"::text AS "decided_by_handle", c."decided_at", c."decision_note",
       c."publish_error", c."published_prompt_id", p."slug" AS "published_slug", c."published_at", c."imported_at", c."updated_at"
  FROM "curation_item" c
  LEFT JOIN "hub" h ON h."id" = c."hub_id"
  LEFT JOIN "profile" pr ON pr."user_id" = c."decided_by"
  LEFT JOIN "prompt" p ON p."id" = c."published_prompt_id";

CREATE VIEW "admin_curation_counts" WITH (security_barrier = true) AS
SELECT "status", "source_name", count(*)::integer AS "items"
  FROM "curation_item"
 GROUP BY "status", "source_name";

-- Official accounts that can own curated prompts.
CREATE VIEW "admin_curation_publisher" WITH (security_barrier = true) AS
SELECT u."id" AS "user_id", pr."handle"::text AS "handle", pr."display_name"
  FROM "user" u
  JOIN "profile" pr ON pr."user_id" = u."id"
 WHERE pr."is_official"
   AND NOT (coalesce(u."banned", false) AND (u."ban_expires" IS NULL OR u."ban_expires" > CURRENT_TIMESTAMP));

-- ---------------------------------------------------------------------------
-- Functions the admin website runs
-- ---------------------------------------------------------------------------

-- Saves a reviewer's edits to a candidate. Refused when someone else changed it first, and for
-- one that is already published or rejected (reopen a rejected one first).
CREATE FUNCTION "prompy_curation_edit"(
    p_actor TEXT, p_item UUID, p_expected TIMESTAMPTZ,
    p_title TEXT, p_about TEXT, p_body TEXT, p_example_input TEXT, p_example_output TEXT,
    p_hub UUID, p_language TEXT, p_best_model TEXT, p_usage TEXT, p_requirements TEXT, p_limitations TEXT,
    p_credit TEXT, p_tags JSONB, p_ai_tools JSONB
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
     WHERE "id" = p_item
    RETURNING "updated_at" INTO v_updated;

    INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
    VALUES (p_actor, 'curation.edit', 'curation_item', p_item::text, jsonb_build_object('title', btrim(p_title), 'status', i."status"));
    RETURN v_updated;
END $$;

-- Accept, reject, mark for a second look, or put back in the queue. Accepting needs a hub and an
-- about text, because a published prompt needs both.
CREATE FUNCTION "prompy_curation_decide"(p_actor TEXT, p_item UUID, p_decision TEXT, p_note TEXT, p_expected TIMESTAMPTZ)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    i "curation_item";
    v_note TEXT := nullif(btrim(coalesce(p_note, '')), '');
BEGIN
    PERFORM "prompy_admin_check_staff"(p_actor);
    IF p_decision NOT IN ('accepted', 'rejected', 'second_look', 'pending') THEN
        RAISE EXCEPTION 'prompy_curation_decision' USING ERRCODE = 'check_violation';
    END IF;
    IF v_note IS NOT NULL AND char_length(v_note) > 500 THEN
        RAISE EXCEPTION 'prompy_curation_note_too_long' USING ERRCODE = 'check_violation';
    END IF;
    SELECT * INTO i FROM "curation_item" WHERE "id" = p_item FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'prompy_curation_not_found' USING ERRCODE = 'no_data_found';
    END IF;
    IF i."status" = 'published' OR i."updated_at" IS DISTINCT FROM p_expected THEN
        RAISE EXCEPTION 'prompy_curation_stale' USING ERRCODE = 'serialization_failure';
    END IF;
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
    RETURN p_decision;
END $$;

-- Creates one real prompt from an accepted candidate, publishes it through the normal approval,
-- and returns the prompt's id. Not granted to anyone: only `prompy_curation_publish` calls it.
CREATE FUNCTION "prompy_curation_publish_one"(p_actor TEXT, p_owner TEXT, p_item UUID) RETURNS UUID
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
    v_attribution := left(concat_ws(' · ', i."credit",
        i."source_name" || ' (' || "prompy_curation_license_label"(i."license") || ' licence)', i."source_url"), 300);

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

-- Publishes every accepted candidate (oldest decision first, up to p_limit) as a prompt of the
-- chosen official account. One that cannot be published (no hub, duplicate text, a tag clash)
-- stays accepted with the reason saved, and the rest still go out. Returns the counts.
CREATE FUNCTION "prompy_curation_publish"(p_actor TEXT, p_owner TEXT, p_limit INTEGER DEFAULT 50) RETURNS JSONB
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
         ORDER BY "decided_at", "id" LIMIT p_limit FOR UPDATE SKIP LOCKED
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

REVOKE EXECUTE ON FUNCTION "prompy_curation_tags_valid"(jsonb) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "prompy_curation_hash"(text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "prompy_curation_placeholders"(text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "prompy_curation_license_label"(text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "prompy_curation_check_admin"(text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "prompy_curation_publish_one"(text, text, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "prompy_curation_edit"(text, uuid, timestamptz, text, text, text, text, text, uuid, text, text, text, text, text, text, jsonb, jsonb) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "prompy_curation_decide"(text, uuid, text, text, timestamptz) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "prompy_curation_publish"(text, text, integer) FROM PUBLIC;

GRANT SELECT ON "admin_curation_item", "admin_curation_counts", "admin_curation_publisher" TO "prompy_admin_site";
GRANT EXECUTE ON FUNCTION
    "prompy_curation_edit"(text, uuid, timestamptz, text, text, text, text, text, uuid, text, text, text, text, text, text, jsonb, jsonb),
    "prompy_curation_decide"(text, uuid, text, text, timestamptz),
    "prompy_curation_publish"(text, text, integer)
    TO "prompy_admin_site";
