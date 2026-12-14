-- Starring rules (issue 10).
--
-- 1. A star may only be added to a prompt that is publicly listed: public,
--    published, with a published revision, and owned by a creator who is not
--    actively banned. The app checks the same rule first; this is the second
--    wall, so the admin website or a future route cannot add stars that the
--    public counts would then include. Whether sample prompts are shown is a
--    per-deployment setting the database does not know, so it stays an app rule.
--
--    The guard locks the prompt row FOR NO KEY UPDATE, the same lock the count
--    update below needs anyway. Two people starring the same prompt then queue
--    instead of both holding a weaker lock and deadlocking on the upgrade, and a
--    star cannot slip in while the prompt is being unpublished.
CREATE FUNCTION "prompy_star_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    listed boolean;
BEGIN
    SELECT p."visibility" = 'public'
           AND p."status" = 'published'
           AND p."published_revision_id" IS NOT NULL
           AND p."published_at" IS NOT NULL
           AND NOT EXISTS (
               SELECT 1 FROM "user" u
                WHERE u."id" = p."owner_id"
                  AND u."banned"
                  AND (u."ban_expires" IS NULL OR u."ban_expires" > CURRENT_TIMESTAMP))
      INTO listed
      FROM "prompt" p
     WHERE p."id" = NEW."prompt_id"
       FOR NO KEY UPDATE OF p;
    IF listed IS NOT TRUE THEN
        RAISE EXCEPTION 'prompy_star_not_allowed' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER "star_guard" BEFORE INSERT ON "star"
    FOR EACH ROW EXECUTE FUNCTION "prompy_star_guard"();

-- 2. star_count is kept per statement instead of per row. Deleting an account
--    removes all its stars in one statement, each on a different prompt. Two
--    accounts deleted at the same moment could lock those prompts in opposite
--    orders and deadlock. Now every statement locks the prompts it touches in id
--    order first, then changes each count once. Counts were never wrong before;
--    one of the two deletes could be aborted. The app still never writes
--    star_count. (Transition tables need one trigger per event.)
DROP TRIGGER "star_count_sync" ON "star";
DROP FUNCTION "prompy_star_count"();

CREATE FUNCTION "prompy_star_count_added"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM 1 FROM "prompt"
        WHERE "id" IN (SELECT "prompt_id" FROM added)
        ORDER BY "id"
        FOR NO KEY UPDATE;
    UPDATE "prompt" p SET "star_count" = p."star_count" + d.n
      FROM (SELECT "prompt_id", count(*)::integer AS n FROM added GROUP BY "prompt_id") d
     WHERE p."id" = d."prompt_id";
    RETURN NULL;
END $$;
CREATE TRIGGER "star_count_added" AFTER INSERT ON "star"
    REFERENCING NEW TABLE AS added
    FOR EACH STATEMENT EXECUTE FUNCTION "prompy_star_count_added"();

CREATE FUNCTION "prompy_star_count_removed"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM 1 FROM "prompt"
        WHERE "id" IN (SELECT "prompt_id" FROM removed)
        ORDER BY "id"
        FOR NO KEY UPDATE;
    -- A prompt deleted in the same statement is already gone and is skipped.
    UPDATE "prompt" p SET "star_count" = p."star_count" - d.n
      FROM (SELECT "prompt_id", count(*)::integer AS n FROM removed GROUP BY "prompt_id") d
     WHERE p."id" = d."prompt_id";
    RETURN NULL;
END $$;
CREATE TRIGGER "star_count_removed" AFTER DELETE ON "star"
    REFERENCING OLD TABLE AS removed
    FOR EACH STATEMENT EXECUTE FUNCTION "prompy_star_count_removed"();

-- A star is a fact about one person and one prompt; it is never moved.
CREATE TRIGGER "star_user_immutable" BEFORE UPDATE OF "user_id" ON "star"
    FOR EACH ROW EXECUTE FUNCTION "prompy_parent_immutable"('user_id');
CREATE TRIGGER "star_prompt_immutable" BEFORE UPDATE OF "prompt_id" ON "star"
    FOR EACH ROW EXECUTE FUNCTION "prompy_parent_immutable"('prompt_id');
