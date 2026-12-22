# Prompy database

PostgreSQL on Neon, managed with Prisma ORM 7. The schema is in `schema.prisma`;
reviewed SQL migrations are in `migrations/`. The design review (ER diagram, every
table, and the reasoning) is the "Prompy data model" page linked from issue #2.

## Setup

1. Put `DATABASE_URL` (Neon pooled connection string) in `.env.local`. See `.env.example`.
2. `npm install` (runs `prisma generate`, which writes the client to `lib/generated/prisma`).
3. `npm run db:migrate:deploy` applies migrations. Prisma uses the direct connection:
   `DIRECT_URL` if set, otherwise `DATABASE_URL` without `-pooler`.

Server code imports the client from `lib/db.ts` (server-only).

## Tables

| Area | Tables |
| --- | --- |
| Better Auth | `user`, `session`, `account`, `verification` |
| Identity | `profile` (public creator profile, `is_official` for the Prompy team, avatar seed or uploaded photo, follower counts), `follow` |
| Taxonomy | `hub`, `tag`, `revision_tag` |
| Content | `prompt` (listing and lifecycle), `prompt_revision` (immutable snapshot), `prompt_revision_body` (full text, locked), `prompt_variant` and `prompt_variant_body` (versions for other AI models, locked), `example` |
| Library | `star`, `collection`, `collection_item` |
| Commerce | `purchase_order`, `payment`, `refund`, `entitlement`, `payment_webhook_event`, `wallet`, `wallet_entry`, `wallet_topup`, `payout_detail`, `withdrawal` |
| Trust | `review_decision`, `revision_test`, `report`, `audit_log` |
| Search and jobs | `search_document` (tsvector), `search_embedding` (pgvector, one row per prompt and model), `search_query_embedding`, `api_rate_limit`, `job_outbox` |

## Better Auth compatibility

`User`, `Session`, `Account` and `Verification` match Better Auth's core schema plus
the admin plugin (`role`, `banned`, `banReason`, `banExpires`, `impersonatedBy`).
Model and field names are what `prismaAdapter(db, { provider: "postgresql" })`
expects; only the table and column names are mapped to snake_case, which the adapter
does not see. Better Auth generates the text IDs for these tables. Put Prompy data in
`Profile`, not on `User`. If you add a Better Auth plugin that needs tables, run its
schema generator against this file and review the result as a new migration.

## Rules that live in SQL, not in schema.prisma

Prisma's schema language cannot express these, so they are in the migration SQL.
Prisma does not read CHECK constraints or triggers, so later diffs leave them alone.

- CHECK constraints: free prompts have no price, paid ones a positive price and
  currency; published means public with a published revision; private means draft or
  archived; slug and handle formats; positive amounts; text length limits.
- Triggers: `star_count` follows real star rows (per statement, locking prompts in id
  order so bulk deletes cannot deadlock); `star_guard` refuses a star unless the prompt is
  public, published and its owner is not actively banned; star rows never move; submitted revisions and their body,
  examples and tags are frozen; the published revision must be an approved revision of
  the same prompt; orders, reports and search rows must name a revision of their prompt;
  an entitlement needs a paid order for the same buyer, prompt and revision;
  variants and their bodies freeze with their revision and can never move to another
  revision or variant; an example's variant must belong
  to the example's revision; example output links and images must be https URLs;
  `audit_log` and `review_decision` are append-only; `profile.follower_count` and
  `following_count` follow real `follow` rows, a follow can never be edited, and
  nobody can follow themselves.
- Prompt reporting (issue #17, migration `20261217030000_report_rules`):
  `report_guard` requires `reporter_id IS NOT NULL`, initial `status = 'open'`
  with null resolution columns, `char_length(btrim(details)) >= 10` (existing
  `report_details_length` caps it at 2,000), a non-owner reporter, and a target
  prompt that is either publicly listed or an owner-archived paid prompt for
  which the reporter holds an active entitlement (locking `prompt FOR SHARE`).
  `report_prompt_immutable` forbids moving a report to another prompt while
  keeping `reporter_id` and `revision_id` free for `ON DELETE SET NULL`.
- Paid access (issue #14, migration `20261216000000_entitlement_rules`):
  `purchase_order_moves` starts every order as `created`, allows only payment
  lifecycle moves (created to attempted, paid, failed, cancelled or expired; attempted
  to paid, failed, cancelled or expired), lets an order become `paid` only when a
  `captured` payment for its exact amount and currency exists, and fixes its buyer,
  prompt, version, amount and currency (the buyer may only be cleared by account
  deletion); `paid_at` is set exactly when paid. `entitlement_moves` lets an
  entitlement only start active and move once to `revoked`, never back, with its links
  fixed; `entitlement_revoked_state` requires `revoked_at` and a reason of
  `chargeback`, `fraud` or `staff` (no refunds). Staff read prompt text only through
  `prompy_admin_read_revision_body` (issue #41).
- Publishing workflow (issue #11): `prompt_status_guard` and
  `prompt_revision_state_guard` allow only the workflow's moves; reviewer moves need
  the transaction-local `prompy.actor = staff` setting, which only the review
  functions set (`prompy_review_approve`, `_request_changes`, `_reject`,
  `prompy_moderation_archive`, `_restore`, all SECURITY DEFINER with EXECUTE revoked
  from PUBLIC). `prompt_revision_one_open_idx` allows one open version per prompt;
  `review_decision_matches` ties each decision to its version's state; notes and
  takedown reasons are length-limited. Views `review_queue` and `review_history` are
  for the admin website. See `docs/review-admin.md`.
- Profile avatars: every profile gets a random `avatar_seed` from the database
  default (existing rows were backfilled by the same default); an uploaded photo is
  `avatar_key` (a `prompy/avatars/...` Cloudinary public id) plus `avatar_version`,
  always set or cleared together.
- Taxonomy (issue #6): hub and tag names are trimmed and length-limited, hub names are
  unique ignoring case (`hub_name_lower_key`, an expression index Prisma cannot declare),
  hub image keys must name a file in `/public/images`, and hub and tag slugs can never
  change once created. Hubs and tags are managed from a separate admin website; see
  `docs/taxonomy-admin.md`.
- `search_document.search_tsv` is a generated column. `search_embedding_qwen_hnsw_idx`
  and `search_embedding_bge_hnsw_idx` are partial HNSW indexes (`vector_cosine_ops`),
  one per embedding model. The schema declares them in a form Prisma accepts, so
  `migrate diff` does not try to drop them.
- Search (issue #9): `prompy_search_refresh(prompt_id)` rebuilds a prompt's
  `search_document` row from its published revision's public fields (never prompt
  bodies) or deletes it, and queues one `search.embed` job when the text changed
  (`job_outbox_search_embed_pending_key` allows one waiting job per prompt). Triggers
  on `prompt`, `prompt_revision`, `revision_tag`, `hub` and `tag` call it. Model names
  are limited by CHECKs; `embed_text` is at most 2,000 characters; query cache keys
  must be SHA-256 hex. The view `search_index_status` (for the admin website) shows
  which model embedded which prompt. `search_embed_event` logs every embedding
  attempt (views `search_embedding_log`, `search_embedding_jobs`), and the admin
  functions `prompy_search_admin_reindex` and `prompy_search_admin_retry_failed`
  have EXECUTE revoked from PUBLIC. See `docs/search.md`.

- Payment gateway (issue #15, migration `20261217000000_payment_gateway`): orders
  and payments record their `provider`; provider order and payment ids are unique
  per provider (not globally). An order freezes its fee split (`fee_bps`,
  `platform_fee_minor`, `creator_earnings_minor`; CHECK `purchase_order_fee_split`:
  the two parts add up to the amount). Provider, fee and `provider_order_id` are
  fixed once set. A `cancelled` or `expired` order may still become `paid`, only
  with a captured payment for the exact amount and currency (a late payment is
  honoured). Payments: CHECK `payment_captured_at_state` (`captured_at` is set
  exactly when captured), and trigger `prompy_payment_moves` (identity fixed,
  status only moves forward, provider and currency must match the order).
  Webhook event errors are at most 200 characters.

- Admin database role (issue #41): `prompy_admin_site` (created `NOLOGIN`, no
  password in git) can read only named admin views and run a short list of
  audited functions; it has no table writes and cannot read `account`,
  `session`, `verification`, `rate_limit`, the body tables or
  `payment_webhook_event`. `prompy_admin_read_revision_body` is the only way to
  read prompt text and writes `revision.body_view` to `audit_log`.
  `prompy_search_refresh` is no longer executable by PUBLIC. Every grant is in
  `docs/admin-database.md` and checked by `tests/integration/admin-role.test.ts`.

- Wallet (issue #85, migration `20261219000000_wallet_ledger`): balances move
  only through `wallet_entry_apply` on an inserted entry; `wallet_guard` refuses
  direct balance changes; entries cannot be updated or deleted; only a
  `chargeback` may go below zero.

- Wallet top-up (issue #86, migration `20261219010000_wallet_topup`):
  `wallet_topup_guard` starts every top-up unpaid and fixes its amount,
  currency, provider, owner and, once recorded, its payment.

- Payouts (issues #89, #90, #93, migrations `20261219040000_payout_details` and
  `20261219050000_withdrawals`): `payout_detail` CHECKs `method` is `bank` or
  `upi` and `sealed` starts `v1.`. `withdrawal` has one open request per user,
  a transfer reference used once, fixed amount and details, and
  `withdrawal_guard` allows only requested, approved, paid or rejected moves.
  Staff act through `prompy_admin_*_withdrawal` and `prompy_admin_reveal_payout`.

## Making a schema change

1. Edit `schema.prisma`.
2. `npm run db:migrate:create -- --name <change>` writes a migration without applying it.
   (`migrate dev` needs a shadow database; on Neon, set `shadowDatabaseUrl` in
   `prisma.config.ts` to a separate branch or database.)
3. Read the SQL. Add any CHECK or trigger by hand. If it drops
   the `search_embedding_*_hnsw_idx` indexes or changes `search_tsv`, remove those lines.
4. `npm run db:migrate:deploy`, then `npm run db:drift` should print an empty migration.

Never edit an applied migration; add a new one.

## Seeding

`npm run db:seed` adds the eight starting hubs (safe to repeat).
`npm run db:seed -- --samples` also publishes the sample prompts from `lib/catalog.ts`, all
marked `is_seed = true`, under one official "Prompy Samples" account and profile
(`prompy_samples`). The script creates that account; it has no password or sign-in method.
Running it again moves any sample seeded earlier under another account to this owner, so
every sample shares one profile (stars are kept). `--owner=<email>` uses a verified account
instead.
`npm run db:seed -- --remove-samples` deletes them again (hubs and tags stay).
Listings show samples only when `SHOW_SAMPLE_CONTENT` allows it (on in development, off in
production unless set), and always label them "Sample".

## trending_rank (issue #127)

The Trending chart, rebuilt nightly by `/api/internal/trending` and never written by a route. Primary key
`(period, prompt_id)`, unique `(period, rank)`. CHECKs (in the migration SQL, not in Prisma): `period` is `week`
or `month`; `rank` and `prev_rank` are between 1 and 1000; the counts are not negative; `spark` has exactly 14
values, none null or negative. Deleting a prompt deletes its rows. The migration also adds `star_created_at_idx`
for the recent-stars queries.

## `platform_setting` (issue #136)

Adjustable limits, one row per setting (key, label, unit, default, allowed range). `value` is NULL while a setting uses
its built-in default. CHECKs (in the migration SQL, not in Prisma): the key format, `0 <= min <= default <= max`, and
`value` inside `min..max`. The member app only reads it (`lib/server/settings.ts`, cached for a minute) and
`lib/settings/definitions.ts` repeats the defaults and ranges (a unit test fails if they differ from the migration's
seed). Only `prompy_admin_setting_set` writes, and it audits `setting.update`.
