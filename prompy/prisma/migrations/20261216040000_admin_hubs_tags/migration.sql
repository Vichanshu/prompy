-- Admin website hubs and tags (issue #49). Two read-only usage views and four
-- audited functions; no table changes. The admin role keeps read-only access to
-- "hub" and "tag" and changes them only through these functions, which check the
-- actor (an unbanned admin or superadmin) in SQL, lock the row, refuse a stale
-- change, and write the audit entry in the same transaction.
--
-- The rules from migration 20261213020000_taxonomy_rules still apply and raise
-- their own errors (name and description lengths, sort order range, image key
-- pattern, duplicate names or slugs, and a slug that can never change).

-- Hubs with how much they are used.
CREATE VIEW "admin_hub_usage" WITH (security_barrier = true) AS
SELECT
    h."id" AS "hub_id",
    h."slug",
    h."name",
    h."description",
    h."image_key",
    h."sort_order",
    h."is_active",
    h."created_at",
    h."updated_at",
    (SELECT count(*) FROM "prompt_revision" r WHERE r."hub_id" = h."id")::integer AS "revisions_count",
    (SELECT count(*) FROM "prompt" p JOIN "prompt_revision" r ON r."id" = p."published_revision_id"
      WHERE r."hub_id" = h."id")::integer AS "published_prompts_count"
FROM "hub" h;

-- Tags with how much they are used.
CREATE VIEW "admin_tag_usage" WITH (security_barrier = true) AS
SELECT
    t."id" AS "tag_id",
    t."slug",
    t."name",
    t."kind"::text AS "kind",
    t."created_at",
    (SELECT count(*) FROM "revision_tag" rt WHERE rt."tag_id" = t."id")::integer AS "revisions_count",
    (SELECT count(*) FROM "revision_tag" rt JOIN "prompt" p ON p."published_revision_id" = rt."revision_id"
      WHERE rt."tag_id" = t."id")::integer AS "published_prompts_count"
FROM "tag" t;

-- Adds a hub (p_id NULL) or edits one. A new hub takes the given slug; an edit never
-- touches the slug. p_expected is the "updated_at" the admin loaded; a different
-- value means someone else changed the hub, and nothing is written.
CREATE FUNCTION "prompy_admin_hub_upsert"(
    p_actor TEXT, p_id UUID, p_slug TEXT, p_name TEXT, p_description TEXT, p_image_key TEXT,
    p_sort_order INTEGER, p_is_active BOOLEAN, p_expected TIMESTAMPTZ
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_old "hub";
    v_id UUID;
BEGIN
    PERFORM "prompy_admin_check_admin"(p_actor);
    IF p_id IS NULL THEN
        v_id := uuidv7();
        INSERT INTO "hub" ("id", "slug", "name", "description", "image_key", "sort_order", "is_active", "updated_at")
        VALUES (v_id, p_slug, p_name, coalesce(p_description, ''), nullif(p_image_key, ''), p_sort_order, p_is_active, CURRENT_TIMESTAMP);
        INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
        VALUES (p_actor, 'hub.create', 'hub', v_id::text, jsonb_build_object('after', jsonb_build_object(
            'slug', p_slug, 'name', p_name, 'description', coalesce(p_description, ''), 'imageKey', nullif(p_image_key, ''),
            'sortOrder', p_sort_order, 'isActive', p_is_active)));
        RETURN v_id;
    END IF;

    SELECT * INTO v_old FROM "hub" WHERE "id" = p_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'prompy_admin_not_found' USING ERRCODE = 'no_data_found';
    END IF;
    IF v_old."updated_at" IS DISTINCT FROM p_expected THEN
        RAISE EXCEPTION 'prompy_taxonomy_changed' USING ERRCODE = 'serialization_failure';
    END IF;
    UPDATE "hub" SET "name" = p_name, "description" = coalesce(p_description, ''), "image_key" = nullif(p_image_key, ''),
           "sort_order" = p_sort_order, "is_active" = p_is_active, "updated_at" = CURRENT_TIMESTAMP
     WHERE "id" = p_id;
    INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
    VALUES (p_actor, 'hub.update', 'hub', p_id::text, jsonb_build_object(
        'before', jsonb_build_object('name', v_old."name", 'description', v_old."description", 'imageKey', v_old."image_key",
                                     'sortOrder', v_old."sort_order", 'isActive', v_old."is_active"),
        'after', jsonb_build_object('name', p_name, 'description', coalesce(p_description, ''), 'imageKey', nullif(p_image_key, ''),
                                    'sortOrder', p_sort_order, 'isActive', p_is_active)));
    RETURN p_id;
END $$;

-- Deletes a hub nothing uses. The database itself refuses a hub any version uses
-- (restrict_violation); that refusal is the answer, nothing is counted first.
CREATE FUNCTION "prompy_admin_hub_delete"(p_actor TEXT, p_id UUID, p_expected TIMESTAMPTZ) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_old "hub";
BEGIN
    PERFORM "prompy_admin_check_admin"(p_actor);
    SELECT * INTO v_old FROM "hub" WHERE "id" = p_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'prompy_admin_not_found' USING ERRCODE = 'no_data_found';
    END IF;
    IF v_old."updated_at" IS DISTINCT FROM p_expected THEN
        RAISE EXCEPTION 'prompy_taxonomy_changed' USING ERRCODE = 'serialization_failure';
    END IF;
    DELETE FROM "hub" WHERE "id" = p_id;
    INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
    VALUES (p_actor, 'hub.delete', 'hub', p_id::text, jsonb_build_object('before', jsonb_build_object(
        'slug', v_old."slug", 'name', v_old."name", 'sortOrder', v_old."sort_order", 'isActive', v_old."is_active")));
END $$;

-- Changes a tag's display name. The slug never changes (a trigger refuses it);
-- p_expected is the name the admin loaded.
CREATE FUNCTION "prompy_admin_tag_rename"(p_actor TEXT, p_id UUID, p_name TEXT, p_expected TEXT) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_old "tag";
BEGIN
    PERFORM "prompy_admin_check_admin"(p_actor);
    SELECT * INTO v_old FROM "tag" WHERE "id" = p_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'prompy_admin_not_found' USING ERRCODE = 'no_data_found';
    END IF;
    IF v_old."name" IS DISTINCT FROM p_expected THEN
        RAISE EXCEPTION 'prompy_taxonomy_changed' USING ERRCODE = 'serialization_failure';
    END IF;
    UPDATE "tag" SET "name" = p_name WHERE "id" = p_id;
    INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
    VALUES (p_actor, 'tag.rename', 'tag', p_id::text,
            jsonb_build_object('slug', v_old."slug", 'before', v_old."name", 'after', p_name));
END $$;

-- Deletes a tag no version uses (the foreign key refuses a used one).
CREATE FUNCTION "prompy_admin_tag_delete"(p_actor TEXT, p_id UUID, p_expected TEXT) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_old "tag";
BEGIN
    PERFORM "prompy_admin_check_admin"(p_actor);
    SELECT * INTO v_old FROM "tag" WHERE "id" = p_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'prompy_admin_not_found' USING ERRCODE = 'no_data_found';
    END IF;
    IF v_old."name" IS DISTINCT FROM p_expected THEN
        RAISE EXCEPTION 'prompy_taxonomy_changed' USING ERRCODE = 'serialization_failure';
    END IF;
    DELETE FROM "tag" WHERE "id" = p_id;
    INSERT INTO "audit_log" ("actor_id", "action", "target_type", "target_id", "data")
    VALUES (p_actor, 'tag.delete', 'tag', p_id::text,
            jsonb_build_object('before', jsonb_build_object('slug', v_old."slug", 'name', v_old."name", 'kind', v_old."kind")));
END $$;

REVOKE EXECUTE ON FUNCTION "prompy_admin_hub_upsert"(text, uuid, text, text, text, text, integer, boolean, timestamptz) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "prompy_admin_hub_delete"(text, uuid, timestamptz) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "prompy_admin_tag_rename"(text, uuid, text, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION "prompy_admin_tag_delete"(text, uuid, text) FROM PUBLIC;

GRANT SELECT ON "admin_hub_usage", "admin_tag_usage" TO "prompy_admin_site";
GRANT EXECUTE ON FUNCTION
    "prompy_admin_hub_upsert"(text, uuid, text, text, text, text, integer, boolean, timestamptz),
    "prompy_admin_hub_delete"(text, uuid, timestamptz),
    "prompy_admin_tag_rename"(text, uuid, text, text),
    "prompy_admin_tag_delete"(text, uuid, text)
TO "prompy_admin_site";
