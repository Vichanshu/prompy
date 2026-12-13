-- Reciprocal follows (A follows B while B follows A) could deadlock: each
-- request locked the two profile rows in the opposite order. Lock both rows in
-- user_id order first, then update the counters. Counts were never wrong; one
-- request was aborted and had to be repeated.

CREATE OR REPLACE FUNCTION "prompy_follow_count"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    pair_follower text := CASE WHEN TG_OP = 'INSERT' THEN NEW."follower_id" ELSE OLD."follower_id" END;
    pair_followee text := CASE WHEN TG_OP = 'INSERT' THEN NEW."followee_id" ELSE OLD."followee_id" END;
    step integer := CASE WHEN TG_OP = 'INSERT' THEN 1 ELSE -1 END;
BEGIN
    PERFORM 1 FROM "profile"
        WHERE "user_id" IN (pair_follower, pair_followee)
        ORDER BY "user_id"
        FOR UPDATE;
    UPDATE "profile" SET "follower_count" = "follower_count" + step WHERE "user_id" = pair_followee;
    UPDATE "profile" SET "following_count" = "following_count" + step WHERE "user_id" = pair_follower;
    RETURN NULL;
END $$;
