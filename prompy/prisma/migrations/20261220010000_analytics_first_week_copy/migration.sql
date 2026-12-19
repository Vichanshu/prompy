-- Activation (issue #103): whether a new member copied someone else's prompt in
-- their first week. Member keys change daily, so this cannot be worked out from
-- events later. A yes or no only: never which prompt, or when.
ALTER TABLE "analytics_signup_source" ADD COLUMN "copied_in_first_week" boolean NOT NULL DEFAULT false;
