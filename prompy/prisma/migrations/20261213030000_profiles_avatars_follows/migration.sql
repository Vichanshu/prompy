-- AlterTable
ALTER TABLE "profile" ADD COLUMN     "avatar_seed" TEXT NOT NULL DEFAULT (gen_random_uuid())::text,
ADD COLUMN     "avatar_version" INTEGER,
ADD COLUMN     "follower_count" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "following_count" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "handle_changed_at" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "follow" (
    "follower_id" TEXT NOT NULL,
    "followee_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "follow_pkey" PRIMARY KEY ("follower_id","followee_id")
);

-- CreateIndex
CREATE INDEX "follow_followee_id_created_at_idx" ON "follow"("followee_id", "created_at" DESC);

-- AddForeignKey
ALTER TABLE "follow" ADD CONSTRAINT "follow_follower_id_fkey" FOREIGN KEY ("follower_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "follow" ADD CONSTRAINT "follow_followee_id_fkey" FOREIGN KEY ("followee_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- Rules Prisma cannot express (issue #7). See prisma/README.md.
-- ---------------------------------------------------------------------------

-- The ADD COLUMN default above runs once per existing row, so every profile
-- already has its own random avatar seed.
ALTER TABLE "profile"
    ADD CONSTRAINT "profile_avatar_seed_format" CHECK ("avatar_seed" ~ '^[A-Za-z0-9_-]{8,64}$'),
    ADD CONSTRAINT "profile_avatar_key_format" CHECK (
        "avatar_key" IS NULL OR "avatar_key" ~ '^prompy/avatars/[A-Za-z0-9_-]{1,64}/[A-Za-z0-9_-]{8,64}$'
    ),
    ADD CONSTRAINT "profile_avatar_pair" CHECK (("avatar_key" IS NULL) = ("avatar_version" IS NULL)),
    ADD CONSTRAINT "profile_avatar_version_positive" CHECK ("avatar_version" IS NULL OR "avatar_version" > 0),
    ADD CONSTRAINT "profile_follow_counts_nonnegative" CHECK ("follower_count" >= 0 AND "following_count" >= 0);

ALTER TABLE "follow" ADD CONSTRAINT "follow_not_self" CHECK ("follower_id" <> "followee_id");

-- Follower and following counts always come from real follow rows.
CREATE FUNCTION "prompy_follow_count"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        UPDATE "profile" SET "follower_count" = "follower_count" + 1 WHERE "user_id" = NEW."followee_id";
        UPDATE "profile" SET "following_count" = "following_count" + 1 WHERE "user_id" = NEW."follower_id";
    ELSIF TG_OP = 'DELETE' THEN
        UPDATE "profile" SET "follower_count" = "follower_count" - 1 WHERE "user_id" = OLD."followee_id";
        UPDATE "profile" SET "following_count" = "following_count" - 1 WHERE "user_id" = OLD."follower_id";
    END IF;
    RETURN NULL;
END $$;

CREATE TRIGGER "follow_count_sync" AFTER INSERT OR DELETE ON "follow"
    FOR EACH ROW EXECUTE FUNCTION "prompy_follow_count"();

-- A follow is a fact about two accounts; it is never edited, only removed.
CREATE TRIGGER "follow_immutable_follower" BEFORE UPDATE OF "follower_id" ON "follow"
    FOR EACH ROW EXECUTE FUNCTION "prompy_parent_immutable"('follower_id');
CREATE TRIGGER "follow_immutable_followee" BEFORE UPDATE OF "followee_id" ON "follow"
    FOR EACH ROW EXECUTE FUNCTION "prompy_parent_immutable"('followee_id');
