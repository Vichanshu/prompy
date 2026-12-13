-- Issue #4: model variants of a prompt, and richer example outputs for the detail page.

-- CreateEnum
CREATE TYPE "output_kind" AS ENUM ('text', 'code', 'image', 'website');

-- AlterTable
ALTER TABLE "example" ADD COLUMN     "output_image_url" TEXT,
ADD COLUMN     "output_kind" "output_kind",
ADD COLUMN     "output_url" TEXT,
ADD COLUMN     "variant_id" UUID;

-- AlterTable
ALTER TABLE "prompt_revision" ADD COLUMN     "best_model" TEXT;

-- CreateTable
CREATE TABLE "prompt_variant" (
    "id" UUID NOT NULL,
    "revision_id" UUID NOT NULL,
    "model_name" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "is_recommended" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "prompt_variant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prompt_variant_body" (
    "variant_id" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "prompt_variant_body_pkey" PRIMARY KEY ("variant_id")
);

-- CreateIndex
CREATE INDEX "prompt_variant_revision_id_position_idx" ON "prompt_variant"("revision_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "prompt_variant_revision_id_model_name_key" ON "prompt_variant"("revision_id", "model_name");

-- CreateIndex
CREATE INDEX "example_variant_id_idx" ON "example"("variant_id");

-- AddForeignKey
ALTER TABLE "prompt_variant" ADD CONSTRAINT "prompt_variant_revision_id_fkey" FOREIGN KEY ("revision_id") REFERENCES "prompt_revision"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prompt_variant_body" ADD CONSTRAINT "prompt_variant_body_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "prompt_variant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "example" ADD CONSTRAINT "example_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "prompt_variant"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- Rules Prisma cannot express (see prisma/README.md)
-- ---------------------------------------------------------------------------

ALTER TABLE "prompt_revision"
    ADD CONSTRAINT "prompt_revision_best_model_length" CHECK ("best_model" IS NULL OR char_length("best_model") BETWEEN 1 AND 60);

ALTER TABLE "prompt_variant"
    ADD CONSTRAINT "prompt_variant_model_name_length" CHECK (char_length("model_name") BETWEEN 1 AND 60),
    ADD CONSTRAINT "prompt_variant_position_nonnegative" CHECK ("position" >= 0);

ALTER TABLE "prompt_variant_body" ADD CONSTRAINT "prompt_variant_body_length" CHECK (char_length("body") BETWEEN 1 AND 20000);

-- Links are shown as buttons and images, so only absolute https URLs are stored.
ALTER TABLE "example"
    ADD CONSTRAINT "example_output_url_https" CHECK ("output_url" IS NULL OR ("output_url" ~ '^https://[^\s/?#]+' AND char_length("output_url") <= 2048)),
    ADD CONSTRAINT "example_output_image_url_https" CHECK ("output_image_url" IS NULL OR ("output_image_url" ~ '^https://[^\s/?#]+' AND char_length("output_image_url") <= 2048));

-- Variants of a frozen revision cannot be added or changed, like its body and examples.
CREATE TRIGGER "prompt_variant_frozen" BEFORE INSERT OR UPDATE ON "prompt_variant"
    FOR EACH ROW EXECUTE FUNCTION "prompy_revision_child_frozen"();

CREATE FUNCTION "prompy_variant_body_frozen"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE s "revision_state";
BEGIN
    SELECT r."state" INTO s
      FROM "prompt_variant" v JOIN "prompt_revision" r ON r."id" = v."revision_id"
     WHERE v."id" = NEW."variant_id";
    IF s IS NOT NULL AND s NOT IN ('editing', 'changes_requested') THEN
        RAISE EXCEPTION 'variant % belongs to a revision frozen in state %', NEW."variant_id", s USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER "prompt_variant_body_frozen" BEFORE INSERT OR UPDATE ON "prompt_variant_body"
    FOR EACH ROW EXECUTE FUNCTION "prompy_variant_body_frozen"();

-- An example's variant must belong to the example's own revision.
CREATE FUNCTION "prompy_example_variant_matches"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW."variant_id" IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM "prompt_variant" WHERE "id" = NEW."variant_id" AND "revision_id" = NEW."revision_id"
    ) THEN
        RAISE EXCEPTION 'variant % is not part of revision %', NEW."variant_id", NEW."revision_id" USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER "example_variant_matches" BEFORE INSERT OR UPDATE OF "revision_id", "variant_id" ON "example"
    FOR EACH ROW EXECUTE FUNCTION "prompy_example_variant_matches"();
