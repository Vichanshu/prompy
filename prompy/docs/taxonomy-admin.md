# Managing hubs and tags from the admin website

Hubs (categories) and tags are managed from Prompy's separate admin website,
which writes to the same Neon database. This site has no admin screens for them:
it reads the database on every request, so a change shows up on the next page
load with nothing to sync or clear.

This page lists what the admin website may change and the rules the database
enforces whatever it sends.

## How this site uses hubs and tags

| Data | Where it shows |
| --- | --- |
| Active hubs (`hub.is_active = true`), by `sort_order` then `name` | `/hubs`, the hub chips and Hub menu on `/explore`, the draft editor's hub list |
| `/hubs/<slug>` | 404 when the hub is hidden or missing |
| A hidden hub on a prompt | The prompt keeps it, but cards and the details page show no hub link, and the editor shows no hub until the creator picks one |
| Tags used by a published public prompt | `/tags` (top 200 by use), `/tags/<slug>`, the Tag and AI tool menus, links on cards and details pages |
| Tags used only by drafts | Never shown publicly. `/tags/<slug>` is a 404 for them |

Tags with `kind = 'ai_tool'` are listed as AI tools ("Works with"); every
other kind is listed as a topic tag.

## Rules the database enforces

Migration `20261213020000_taxonomy_rules` (plus the earlier schema) refuses:

| Change | Error |
| --- | --- |
| Changing a hub's or tag's `slug` | `check_violation` (23514). Slugs are public URLs and how the editor finds an existing tag |
| Hub name empty, over 60 characters, or with leading or trailing spaces | `check_violation` |
| Two hubs whose names differ only by case | `unique_violation` (23505) on `hub_name_lower_key` |
| Hub description over 300 characters, `sort_order` outside 0 to 9999 | `check_violation` |
| Hub slug that is not lowercase `a-z0-9` words joined by single hyphens, or over 60 characters | `check_violation` |
| Hub `image_key` that is not a plain file name ending in `.webp`, `.png`, `.jpg`, `.jpeg` or `.svg` | `check_violation` |
| Tag name empty, over 40 characters, or with leading or trailing spaces | `check_violation` |
| Duplicate hub or tag slug | `unique_violation` |
| Deleting a hub that any revision (published or draft) uses | `restrict_violation` (23001) |
| Deleting a tag that any revision uses | `restrict_violation` or `foreign_key_violation` (23503) |

Show these as plain messages in the admin website rather than retrying.

## What the admin website should do

- **Add a hub:** insert with a new UUID v7 `id`, a slug made from the name
  (lowercase Latin letters, digits and hyphens; type one by hand when the name
  has no Latin letters), and `updated_at = now()`.
- **Edit a hub:** change `name`, `description`, `image_key`, `sort_order` and
  `is_active` freely, and set `updated_at = now()`. Never change `slug`. To
  avoid two admins overwriting each other, update with
  `WHERE id = $1 AND updated_at = $2` (the value you loaded) and treat 0 rows as
  "changed by someone else, reload".
- **Remove a hub:** hide it (`is_active = false`). Delete only a hub nothing has
  used; the database refuses otherwise, so attempt the delete and show the
  refusal instead of counting first.
- **Hub images:** `image_key` must name a file in this site's `/public/images`
  (today one photo per starting hub, `hub-students.webp`, `hub-accounting.webp`,
  `hub-work.webp`, `hub-writing.webp`, `hub-careers.webp`, `hub-business.webp`,
  `hub-coding.webp`, `hub-everyday.webp`, plus the older shared artwork
  `categories.webp`, `observatory.webp`, `resource-plates.webp`,
  `creator-portraits.webp`). An unknown name shows the default artwork. The hub
  photos are free photos from Unsplash (Unsplash License); credits are in
  `public/images/CREDITS.md`.
- **Fix a tag's display name:** only changes that keep the same slug, such as
  capital letters, spacing or accents (`Javascript` to `JavaScript`). For a tag
  whose slug starts with `u-` (names with no Latin letters), change only letter
  case. A rename that would give a different slug makes the editor create a
  second tag the next time someone types the new name.
- **Delete a tag:** only tags no revision uses (for example left over from
  deleted drafts). Do not delete and recreate a used tag; merges and real
  renames are not supported because submitted revisions' tags are frozen.
- **Kind:** leave `kind` alone on used tags. Moving a tag between topic and
  AI tool changes where every prompt using it lists it.
- **Audit:** write an `audit_log` row (`actor_id`, `action` such as
  `hub.update`, `target_type` `hub` or `tag`, `target_id`, and the before and
  after values in `data`) in the same transaction as each change.

## Database access for the admin website

The admin website connects with its own Postgres role, `prompy_admin_site`,
never with the owner connection string. The role, its grants and the steps to
give it a password are in [admin-database.md](admin-database.md) (issue #41).
It gets **read-only** access to `hub` and `tag`; it has no direct write on them.
Hub and tag changes go through audited `SECURITY DEFINER` functions added
with the hubs and tags screens (issue #49, migration `20261216040000_admin_hubs_tags`), which write the `audit_log` row
described above in the same transaction. Schema changes stay in this
repository's `prisma/migrations`, so the two sites never disagree about the
tables.
