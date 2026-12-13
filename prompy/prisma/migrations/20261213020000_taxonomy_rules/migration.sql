-- Taxonomy rules (issue #6).
--
-- Hubs and tags are managed from a separate admin website that writes to this
-- database directly, so the rules the site relies on live here, not only in
-- application code. Rules Prisma cannot express are documented in prisma/README.md.

-- Hub: trimmed names up to 60 characters, short descriptions, a bounded sort
-- order, a slug that fits browse URLs and an image key that names a file in
-- /public/images (the same pattern lib/discovery/hub-art.ts accepts).
ALTER TABLE "hub"
    ADD CONSTRAINT "hub_name_length" CHECK (char_length("name") BETWEEN 1 AND 60 AND "name" = btrim("name")),
    ADD CONSTRAINT "hub_description_length" CHECK (char_length("description") <= 300),
    ADD CONSTRAINT "hub_sort_order_range" CHECK ("sort_order" BETWEEN 0 AND 9999),
    ADD CONSTRAINT "hub_slug_length" CHECK (char_length("slug") <= 60),
    ADD CONSTRAINT "hub_image_key_format" CHECK (
        "image_key" IS NULL OR "image_key" ~* '^[a-z0-9][a-z0-9_-]*\.(webp|png|jpe?g|svg)$'
    );

-- Two hubs may not differ only by letter case.
CREATE UNIQUE INDEX "hub_name_lower_key" ON "hub" (lower("name"));

-- Tag: trimmed names up to 40 characters (the editor's limit) and slugs that
-- fit browse URLs (lib/discovery/query.ts accepts up to 80).
ALTER TABLE "tag"
    ADD CONSTRAINT "tag_name_length" CHECK (char_length("name") BETWEEN 1 AND 40 AND "name" = btrim("name")),
    ADD CONSTRAINT "tag_slug_length" CHECK (char_length("slug") <= 80);

-- Slugs are public URLs (/hubs/<slug>, /tags/<slug>) and tag slugs are how the
-- editor finds an existing tag, so they never change once created.
CREATE FUNCTION "prompy_slug_immutable"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW."slug" IS DISTINCT FROM OLD."slug" THEN
        RAISE EXCEPTION '%.slug cannot change (% -> %)', TG_TABLE_NAME, OLD."slug", NEW."slug"
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER "hub_slug_immutable" BEFORE UPDATE OF "slug" ON "hub"
    FOR EACH ROW EXECUTE FUNCTION "prompy_slug_immutable"();
CREATE TRIGGER "tag_slug_immutable" BEFORE UPDATE OF "slug" ON "tag"
    FOR EACH ROW EXECUTE FUNCTION "prompy_slug_immutable"();
