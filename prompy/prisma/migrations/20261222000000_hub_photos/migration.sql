-- Each starting hub gets its own photo (hub-<slug>.webp in the app's public/images).
--
-- Data only: no table, column or grant changes. A hub moves to its photo only while it
-- still shows the shared artwork the seed gave it, so a picture an admin picked is kept.
-- Hubs added later, and any other hub, are untouched.
UPDATE "hub" AS h
SET "image_key" = v."new_key", "updated_at" = CURRENT_TIMESTAMP
FROM (VALUES
    ('students',   'categories.webp',        'hub-students.webp'),
    ('accounting', 'resource-plates.webp',   'hub-accounting.webp'),
    ('work',       'observatory.webp',       'hub-work.webp'),
    ('writing',    'categories.webp',        'hub-writing.webp'),
    ('careers',    'creator-portraits.webp', 'hub-careers.webp'),
    ('business',   'resource-plates.webp',   'hub-business.webp'),
    ('coding',     'observatory.webp',       'hub-coding.webp'),
    ('everyday',   'categories.webp',        'hub-everyday.webp')
) AS v ("slug", "old_key", "new_key")
WHERE h."slug" = v."slug" AND h."image_key" IS NOT DISTINCT FROM v."old_key";
