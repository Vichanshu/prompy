# Architecture

Snapshot of `main` at `d90bf50` (2026-12-13, PR #28 merged). Open PRs are noted
where they change this picture.

## Stack

| Layer | Choice |
| --- | --- |
| Framework | Next.js 16 (App Router), React 19, TypeScript 5 |
| Styling | Tailwind CSS 3 plus route-specific CSS in `prompy/styles/`; every colour is a token in `prompy/styles/theme.css` (light and dark, issue #121) |
| Database | PostgreSQL on Neon, with pgvector for search embeddings |
| ORM | Prisma 7 with `@prisma/adapter-pg`; client generated to `lib/generated/prisma` |
| Auth | Better Auth 1.7 with the Prisma adapter and admin plugin (roles, bans) |
| Email | Better Auth Infra, or Resend, or dev console fallback |
| Avatars (PR #29) | DiceBear Voxel Art generated server-side; photo uploads to Cloudinary |
| Prompt card image | The card shows the prompt's output: the image of its first saved example that has `output_image_url`. Demo phase: prompts without one show one of five demo outputs on `i.pinimg.com`, picked from a hash of the prompt id (`lib/discovery/output-image.ts`). Shown as a CSS background, so no `next/image` host setting. The app sets no page-wide content security policy; if one is added, `img-src` must allow `https://i.pinimg.com` |
| Hub images | One free Unsplash photo per starting hub in `prompy/public/images/hub-<slug>.webp` (credits in `public/images/CREDITS.md`), chosen by the hub's `image_key`; the admin website's picture list (`HUB_IMAGES`) offers them |
| Tests | Node's built-in runner (`node:test`), no Vitest/Jest |
| Hosting | Vercel, deployed by a GitHub Actions workflow |

## Repository layout

```
/                         repo root
├─ .github/workflows/     deploy.yml (build + prebuilt deploy to Vercel)
├─ context/               this folder
├─ blue_website_trial/    old "Atelier AI" prototype, kept for reference only (retired)
├─ prompy_admin/          the separate admin website (issue #40; see "Admin website" below)
└─ prompy/                the app
   ├─ app/                routes (pages and app/api/* route handlers)
   ├─ components/         UI, grouped by feature (browse, create, prompt-detail, auth, ui ...)
   ├─ lib/
   │  ├─ auth/            Better Auth server/client, roles, session helpers, redirects
   │  ├─ server/          server-only data access: discovery, drafts, prompt-detail, profiles,
   │  │                   api (withAuth), read-json, http-error, email, env
   │  ├─ discovery/       pure listing/query helpers
   │  ├─ drafts/          shared validation, limits, text helpers, client
   │  ├─ prompt-detail/   access rules, serializer, output kinds (pure, unit tested)
   │  ├─ dashboard/       dashboard sections, links, feature flags (pure, unit tested)
   │  ├─ library/         owner list scopes, stages, cursors, readiness (pure)
   │  ├─ payments/        provider-neutral payments: types, `PaymentProvider` interface, policy,
   │  │                   fees, config, registry; `providers/<name>/` holds one gateway (pure + tested)
   │  ├─ checkout/        browser-side checkout helpers (no gateway names)
   │  ├─ theme/           light/dark theme rules and the start-up script (pure, unit tested)
   │  ├─ catalog.ts       legacy sample catalog (still used by a few pages; seed source)
   │  └─ db.ts            lazy server-only Prisma client
   ├─ prisma/             schema.prisma, migrations/, README.md
   ├─ scripts/            seed.mjs, set-role.mjs
   ├─ tests/              unit/, integration/ (real DB), support/ (loader hooks)
   ├─ docs/               authentication, backend-contract, taxonomy-admin
   └─ proxy.ts            site-wide sign-in gate
```

## Light and dark theme (issue #121)

- **Tokens.** `prompy/styles/theme.css` holds every colour as a CSS custom
  property: a light block (`:root`, the original palette) and a dark block
  (`:root[data-theme="dark"]`, the "night field" palette). The other
  stylesheets and components use only these tokens; a unit test
  (`tests/unit/theme.test.ts`) fails on a hard-coded colour and checks
  WCAG AA contrast for the main text pairs in both themes. Panels that are
  dark in both themes (footer, code output) and text on photos have tokens
  defined once.
- **One shared context.** `components/providers/theme-provider.tsx` wraps the
  whole app in the root layout. `useTheme()` gives `theme`, `setTheme` and
  `toggleTheme`; the theme itself is the `data-theme` attribute on `<html>`,
  which all CSS follows. The landing page's contour canvas re-reads the
  colours when the theme changes. Tailwind has `paper`, `ink` and `surface`
  colours backed by the tokens.
- **No flash.** `lib/theme/theme.ts` builds a small inline script that runs in
  `<head>` before paint: the saved choice (`localStorage` key `prompy-theme`)
  or else the device's light/dark setting. Nothing is stored on the server.
  Other open tabs follow a change; the device setting is followed until the
  visitor picks.
- **Toggle.** `components/theme-toggle.tsx`, a sun/moon button in the header on
  every page (`aria-pressed`).
- Scope: the member app only. The admin website and emails keep their own
  styling.

## Data model overview

26 tables at first (PR #22), extended by later migrations. Details and every
SQL rule are in `prompy/prisma/README.md`.

| Area | Tables |
| --- | --- |
| Better Auth | `user`, `session`, `account`, `verification`, `rate_limit` |
| Identity | `profile` (public creator profile; `is_official` for the Prompy team) |
| Taxonomy | `hub`, `tag`, `revision_tag`, `hub_request` (members' requests for a hub; the admin site decides) |
| Curation | `curation_item` (collected open-licence prompts waiting for review; status pending, accepted, second_look, rejected, published) |
| Content | `prompt` (listing, owner, lifecycle, price), `prompt_revision` (immutable snapshot), `prompt_revision_body` (locked text), `prompt_variant`, `prompt_variant_body`, `example` |
| Library | `star`, `collection`, `collection_item` |
| Commerce | `purchase_order`, `payment`, `refund`, `entitlement`, `payment_webhook_event` |
| Trust | `review_decision`, `revision_test`, `report`, `audit_log` |
| Search and jobs | `search_document` (tsvector, public text only), `search_embedding` (pgvector, one row per prompt and model, partial HNSW per model), `search_query_embedding` (hashed query cache), `search_embed_event` (embedding log), `api_rate_limit`, `job_outbox`; admin views `search_index_status`, `search_embedding_jobs`, `search_embedding_log` |

Key design points:

- Locked text lives in separate body tables, so listing, search and profile
  queries cannot select it by accident.
- `prompt` (listing) is separate from `prompt_revision` (reviewed content); a
  submitted revision and its body, examples and tags are frozen by triggers.
- Visibility, publication status and free/paid are three independent fields with
  CHECKs blocking impossible combinations.
- `star_count` is kept by per-statement triggers from real star rows, and
  `star_guard` allows stars only on publicly listed prompts of creators who are
  not banned; `audit_log` and
  `review_decision` are append-only; hub and tag slugs never change.
- Deleting a user leaves their prompts with a null owner.

Migrations on `main`:

| Migration | From |
| --- | --- |
| `20261212000000_init`, `20261212000100_fix_paid_price_check` | PR #22 |
| `20261212010000_better_auth_rate_limit` | PR #24 |
| `20261213000000_prompt_variants_and_outputs`, `20261213010000_lock_variant_parents` | PR #27 |
| `20261213020000_taxonomy_rules` | PR #28 |
| `20261213030000_profiles_avatars_follows`, `20261213040000_follow_count_lock_order` | PR #29 (merged; both applied to production, the second on 2026-12-14 together with the search migrations) |
| `20261214000000_hybrid_search` | Issue #9, PR #33 (applied to production 2026-12-14) |
| `20261214010000_search_admin` | Issue #9 admin tools: embedding log, jobs view, re-index functions (applied to production 2026-12-14) |
| `20261214020000_search_review_fixes` | PR #33 review: `pg_temp` last in SECURITY DEFINER search functions, hub row lock in `prompy_search_refresh` (applied to production 2026-12-14) |
| `20261214030000_star_rules` | Issue #10: `star_guard` trigger, deadlock-safe per-statement star counts, star rows immutable (applied to production 2026-12-14, after a Neon backup branch) |
| `20261215010000_admin_database_role` | Issue #41: role `prompy_admin_site`, admin views (users, login methods, sessions, prompts, orders, payments, refunds, webhooks), `prompy_admin_read_revision_body`, grants (applied to production 2026-12-15, tested first on a Neon test branch) |
| `20261215020000_admin_database_role_review_fixes` | Issue #41 PR review: `refunded_minor` counts processed refunds only (+ `pending_refund_minor`), audited admin-only wrappers for the two search functions, audit-boundary note on the body read (applied to production 2026-12-15 after `20261215010000`; tested on Neon test branch `admin-database-role`) |
| `20261217010000_admin_reports_queue` | Issue #53 (applied to production 2026-12-17): views `admin_report_queue`, `admin_report_detail`, `admin_content_matches` (select-only for `prompy_admin_site`) and audited `SECURITY DEFINER` functions `prompy_admin_resolve_report` (reviewer and admin; stale, own-prompt and note rules in SQL) and `prompy_admin_bulk_dismiss_reporter` (admin; up to 50 ids); helper `prompy_admin_report_note`; no write grant on `report` |
| `20261217030000_report_rules` | Issue #17: `report_guard` trigger (requires reporter, initial `open` state, details >= 10 chars, non-owner, publicly listed or entitled buyer on owner-archived paid prompt of non-banned creator) and `report_prompt_immutable` (pending Neon test branch & production approval) |
| `20261217020000_admin_test_records` | Issue #54 (applied to production 2026-12-17): append-only `revision_test` trigger, views `admin_revision_tests` and `admin_revision_labels`, audited `prompy_admin_record_test` |
| `20261217050000_admin_test_records_bound` | Issue #54 review fixes (applied to production 2026-12-18): records carry `submission_at`, labels count only the current submission, `prompy_admin_record_test` takes the submission time and merges a double submit |
| `20261217060000_admin_orders` | Issue #55 (applied to production 2026-12-18): view `admin_order_webhooks`, three columns appended to `admin_order_overview`, audited `prompy_admin_revoke_entitlement` (admin only, reason chargeback, fraud or staff, stale and own-purchase refusals); no new write grant |
| `20261218010000_admin_security` | Issue #57 (applied to production 2026-12-19): views `admin_staff_sessions`, `admin_security_changes`, `admin_signin_daily`, function `prompy_admin_signin_attention` (admin-checked, returns addresses), and `prompy_admin_revoke_staff_sessions` replaced to follow the staff hierarchy (admin: reviewers; superadmin: admins; never the superadmin or yourself). No table changes, no new write grant |
| `20261219010000_admin_security_fixes` | Issue #57 review fixes (applied to production 2026-12-19): `prompy_admin_revoke_staff_sessions` now also requires the target to still hold the reviewer or admin role (a removed person keeps a login row, so a revoke that raced with the removal succeeded and audited a wrong role). Same signature and privileges, no table or grant changes |
| `20261219020000_admin_self_review` | Admins are reviewers too, and only admins act on their own prompts (applied to production 2026-12-19): helper `prompy_staff_may_decide_own`, the self check of `prompy_review_check_reviewer`, `prompy_admin_resolve_report` and `prompy_admin_record_test` made role-aware, `prompy_admin_bulk_dismiss_reporter` no longer skips the actor's own prompts, and the trigger `audit_log_mark_own` that adds `ownPrompt` to the audit entry. Same signatures and grants, no table changes |
| `20261219030000_admin_self_review_fixes` | Review fix for the row above (applied to production 2026-12-19): `prompy_admin_bulk_dismiss_reporter` marks its batch audit entry `ownPrompt` when a report it actually dismissed is about the acting admin's own prompt (the trigger cannot, the entry has no promptId). Same signature and grants |
| `20261219050000_admin_star_daily` | Issue #98 (applied to production 2026-12-19): view `admin_star_daily` |
| `20261219070000_order_environment` | Issue #97 (applied to production 2026-12-19): `environment` (`sandbox` or `live`, default `sandbox`, fixed by a trigger) on `purchase_order` and `wallet_topup`; `admin_order_overview` gains the column; `orders_paid` in `admin_user_overview` counts live orders only |
| `20261219080000_analytics_events` | Issue #99 (applied to production 2026-12-19): tables `analytics_event`, `analytics_member_day`, `analytics_signup_source`, `analytics_daily`, `analytics_salt`, `analytics_status`; views `admin_analytics_daily` and `admin_analytics_status` |
| `20261220010000_analytics_first_week_copy` | Issue #103 (applied to production 2026-12-19): `copied_in_first_week` on `analytics_signup_source` |
| `20261221000000_admin_analytics_today` | Issue #105 (applied to production 2026-12-20): view `admin_analytics_today`, one row of counts for the current UTC day |
| `20261223000000_admin_curation` | Prompt curation (applied to production 2026-12-21 after backup branch `backup-before-admin-curation-2026-12-21`): table `curation_item` (collected open-licence prompts, never public), views `admin_curation_item`, `admin_curation_counts`, `admin_curation_publisher`, functions `prompy_curation_edit`, `prompy_curation_decide`, `prompy_curation_publish` (admin only) and their helpers |
| `20261226000000_hub_requests` | Request a hub (**not yet applied to production**): table `hub_request` with CHECKs and two triggers (name tidy and repeat key, refuses an existing hub name, 3 open requests per member; decided requests are frozen), view `admin_hub_request_queue` and the audited function `prompy_admin_resolve_hub_request` for the admin role |
| `20261226010000_hub_requests_fixes` | PR #145 review (**not yet applied to production**): existing hub names are compared tidied (extra inner spaces) in the insert trigger and in the admin view; the freeze trigger lets a deleted handler's link be cleared |
| `20261223010000_admin_curation_fixes` | PR #128 review (applied to production 2026-12-21 with the one above): edits and the decision in one function call, duplicate hash trims after collapsing spaces, attribution is never cut, failed candidates publish last |
| `20261222000000_hub_photos` | Hub photos (data only, **not yet applied to production**): the eight starting hubs move from the shared artwork to their own `hub-<slug>.webp`, only where the seed's picture is still set |
| `20261217040000_admin_reports_queue_fixes` | Issue #53 review fixes (applied to production 2026-12-17): bulk dismiss leaves out the acting admin's own prompts; `admin_content_matches` returns one row per other prompt with its newest matching title |

## Authentication and access

- Better Auth endpoints at `/api/auth/*`. Email and password (verification
  required), Google and GitHub (each enabled only when its keys are set), password
  reset, database sessions (7 days, refreshed daily, no cookie cache), rate limits
  stored in the DB.
- Roles in `user.role`: `user`, `reviewer`, `admin`. `/moderation` is a 404 for
  everyone else. Better Auth's admin endpoints are not served here.
- `proxy.ts`: only the pages in `lib/auth/public-pages.ts` are public (browsing,
  hubs, tags, creators, trending, prompt pages with a half-shown free prompt, privacy,
  `/auth*`). Other pages redirect to `/auth?next=...`; unverified accounts go to `/auth/verify-email`. Prompy API
  routes return 401 and re-check the session.
- Owner APIs under `/api/me/*` use `withAuth`. Paid access is decided in
  `lib/prompt-detail/access.ts`.
- Owner dashboard (issue #12): `/dashboard` (overview) and
  `/dashboard/<private|drafts|published|starred|purchases>`, served by
  `lib/server/dashboard.ts` and `lib/server/library.ts` for the session user
  only. `/library` redirects there. Creator pages (`/creator/<handle>`) show
  visitors public data only; owner-only tabs are refused on the server, and the
  owner can preview the visitor view with `?view=visitor`.

Full detail: `prompy/docs/authentication.md` and `prompy/docs/backend-contract.md`.

## Search (issue #9, branch `hybrid-search`)

Hybrid search: a Postgres full-text leg and a pgvector leg, both filtered in SQL,
merged with weighted Reciprocal Rank Fusion (k 60, 100 candidates per leg, 200
results max). Embeddings: Qwen3-Embedding-0.6B on Cloudflare Workers AI's free
plan, with bge-m3 as a complete second index used when Qwen3 fails; both 1024
dimensions. The database keeps `search_document` in sync by triggers and queues
embedding jobs; jobs run after searches, from a daily Vercel Cron route and from
`npm run search:index`. Users never see model names; the admin website reads the
`search_index_status` view, the job queue from `search_embedding_jobs` and the full
embedding log from `search_embedding_log`, and queues work with
`prompy_search_admin_reindex` / `prompy_search_admin_retry_failed`. Details:
`prompy/docs/search.md`.

Browse pages submit search and filters with `next/form` (client-side
navigation, still a plain GET form without JavaScript). The results column is
its own Suspense boundary keyed by the query, so a new search shows a results
skeleton and re-renders only that column; the header, heading and sidebar stay.

## Starring (issue #10, PR #36)

- `PUT` / `DELETE /api/me/stars/<promptId>` (`app/api/me/stars/[promptId]/route.ts`)
  through `withAuth`; logic in `lib/server/stars.ts`; pure button state and
  messages in `lib/stars/state.ts`; the button is `components/star-button.tsx`
  (on every prompt card and the details page).
- Per-person limit through the shared fixed-window counter in
  `lib/server/rate-limit.ts` (moved out of search; search keeps its embedding
  budget in `lib/server/search/rate-limit.ts`).
- The public-listing rule (`publicPromptWhere`, `isPubliclyListed`, the search
  SQL) also hides prompts of actively banned creators.
- Lists mark the viewer's stars with one query per page (`withViewerStars`).
- Collections (`/collections` and `/collections/<slug>`, issue #143) use
  curated topic-tag rules from `prompy/lib/collections/definitions.ts` and
  request-time queries in `lib/server/collections.ts`. Overview, homepage
  links and paginated details share public-discovery eligibility; counts
  and previews/results use repeatable-read snapshots. Only published-revision
  topic tags match. Empty themes are hidden from discovery but keep their
  detail URLs. Collections remain behind sign-in and noindex. The existing
  explicit-membership tables are unchanged and unused by these rule-based
  views. No new migration, job or environment variable. See `prompy/docs/collections.md`.

## Publishing workflow (issue #11)

- Statuses on `prompt.status`: `draft`, `submitted`, `published`,
  `changes_requested`, `rejected`, `archived`. Versions
  (`prompt_revision.state`): `editing`, `submitted`, `changes_requested`,
  `approved`, `rejected`, `superseded`. At most one open version (editing,
  submitted or changes requested) per prompt (`prompt_revision_one_open_idx`).
- Owner routes (all `withAuth`, owner-only, same 404 for missing or someone
  else's prompt): `POST /api/me/prompts/<id>/submit`, `/withdraw` (both take
  `{ revisionId }`), `/archive`, `/restore`, and `POST` / `DELETE
  /api/me/prompts/<id>/update` to start or discard an update. Logic in
  `lib/server/publishing.ts`; shared button rules in `lib/publishing/rules.ts`.
- Updates of a live prompt are a new version; the live one stays published
  until approval swaps `published_revision_id` and marks the old version
  `superseded`. A proposed price lives on the version
  (`proposed_access`, `proposed_price_minor`, `proposed_currency`).
- Staff take-downs set `prompt.archived_by_staff` and `archive_reason`.
- Migration `20261215000000_publishing_workflow` adds triggers that allow only
  the listed moves (`prompt_status_guard`, `prompt_revision_state_guard`,
  `review_decision_matches`), the review functions
  `prompy_review_approve` / `_request_changes` / `_reject` and
  `prompy_moderation_archive` / `_restore` (SECURITY DEFINER, EXECUTE revoked
  from PUBLIC), and the views `review_queue` and `review_history`. Staff moves
  are marked by the transaction-local setting `prompy.actor = staff`, which only
  those functions (and the seed script and test helper) set. Details and grants
  for the admin website: `prompy/docs/review-admin.md`.
- Migration `20261215010000_admin_database_role` (issue #41) creates the admin
  website's Postgres role `prompy_admin_site` (`NOLOGIN`; the owner sets the
  password in the Neon console, never in git). It can read only named
  `admin_*` views plus the earlier review and search views and `hub` / `tag`,
  and run a short list of audited `SECURITY DEFINER` functions. It cannot read
  `account`, `session`, `verification`, `rate_limit`, the body tables or raw
  payment tables, and has no table writes. Prompt text comes only from
  `prompy_admin_read_revision_body`, which writes `revision.body_view` to
  `audit_log`. The
  follow-up migration `20261215020000_admin_database_role_review_fixes` makes
  the search re-index and retry run through audited admin-only wrappers
  (`prompy_admin_search_*`) and counts only processed refunds as refunded. The migration also revokes `prompy_search_refresh` from PUBLIC.
  Every grant is listed in `prompy/docs/admin-database.md` and enforced by
  `tests/integration/admin-role.test.ts`.

## Paid prompt access (issue #14)

- `lib/server/prompt-access.ts` decides who sees a listing and who reads its
  text, for the details page, `GET /api/prompts/:slug` and the checkout page.
  The viewer comes only from the session; access is checked on every request;
  the prompt and checkout pages call `connection()` so they are never
  prerendered or cached.
- `lib/server/entitlements.ts` is the interface for the payment webhook
  (issue 15): `grantEntitlementForPaidOrder` (idempotent; reports a second
  purchase of the same prompt as `duplicate` without writing) and
  `revokeEntitlementForOrder` (chargeback, fraud or staff). Both run in the
  caller's transaction and write `audit_log` (`entitlement.granted`,
  `entitlement.revoked`).
- Migration `20261216000000_entitlement_rules`: order and entitlement state
  triggers and `entitlement.updated_at` (see `prompy/prisma/README.md`); applied to production 2026-12-16. Staff
  read prompt text through the admin role's `prompy_admin_read_revision_body`
  (issue #41), not through this app.
- `GET /api/prompts/:slug` allows 120 reads a minute per person (429 after).
- `/checkout/:slug` reads the database (public fields only), sends owners and
  buyers back to the prompt, and still collects no payment until issue 15.

## Payments (issue #15)

- **Layers.** `lib/payments/` is pure and provider-neutral (types, policy, fees,
  config, IP allowlist, registry). `lib/payments/providers/cashfree/` is the only
  place that knows Cashfree: `client.ts` (the only import of `cashfree-pg`),
  `signature.ts`, `events.ts`, `money.ts`, `config.ts`, `index.ts`. Services live in
  `lib/server/payments/` (`record`, `webhook`, `confirm`,
  `transaction`). Browser side: `components/checkout/` with one launcher file per
  gateway under `launchers/`. To change gateway: add a provider folder, one
  registry line, one launcher, set `PAYMENT_PROVIDER`.
- **Routes.** `GET /api/me/checkout/:orderId` and `POST .../confirm` (signed-in
  buyer, own order only; for orders from before the wallet), `POST
  /api/webhooks/:provider` (no sign-in; the signature is the gate; `proxy.ts`
  exempts `/api/webhooks/`). Pages: `/checkout/:slug` (buy from the wallet, or
  add money; an honest notice when payments are not configured) and
  `/checkout/order/:orderId` (return page for old orders).
- **Flow.** Money enters only as a wallet top-up; a prompt is bought from the
  wallet in one transaction (see Wallet). A gateway payment is applied only by
  `recordPayment` (verified webhook or confirm, which asks the provider): it
  checks provider, currency and exact amount, then credits a top-up or, for an
  old order, marks it paid and grants access. Webhook events are stored once
  (`payment_webhook_event`, unique per provider and event id) and handled once.
- **Migration** `20261217000000_payment_gateway` (see `prompy/prisma/README.md`):
  per-provider uniqueness, the fee columns, payment guards. Applied to a Neon test
  branch; production is applied only with the owner's approval.
- **Review follow-ups (PR 75).** Migration `20261217010000_order_dispute_lost` adds
  `purchase_order.dispute_lost_at`: a lost dispute is kept on the order even when
  it arrives before the payment, and a later capture is recorded as paid but never
  grants access (audited as `payment.captured_after_dispute`). Checkout replaces an
  out-of-date open order only after the provider confirms the old one is closed
  (`PaymentProvider.closeOrder`; Cashfree terminate, then read back); if it cannot
  be confirmed, nothing is replaced. The return page also asks the provider about
  cancelled or expired orders, because a late payment is honoured.
- **Test and live orders (issue #97).** `environment` on `purchase_order` and
  `wallet_topup` is set by the server from the provider's keys (`storedEnvironment` in
  `lib/payments/registry.ts`) and never changes. Only `live` orders count as revenue, paid
  orders or buyers on the admin website; test orders are labelled and can be filtered.
  **Before going live, clear wallet balances that came from sandbox top-ups:** a wallet
  does not know which of its money was test money, so it could buy a prompt as a live order
  and become a creator's withdrawable earnings.
- **Environment cutover rule.** Orders and top-ups store which environment they came from,
  but the app holds one set of keys. Switch `CASHFREE_ENV` or the account keys only on a
  database where no payment session was ever issued. Otherwise the old account's
  webhook and API path must be kept until every open session is closed or
  reconciled, and afterwards for later disputes on recorded payments, because
  anything signed with the old secret fails verification.
- **Rollback rule.** Once payment sessions have been issued, do not roll the app back
  to a version without the webhook, confirm and dispute handlers. To stop new sales,
  keep this version deployed and remove the pay path (or close checkout), so
  callbacks are still handled.
- **Dashboard.** `FEATURE_LIVE.purchases` is true; Purchases lists the buyer's
  active entitlements.
- **Confirmed in the Cashfree sandbox (2026-12-16):** the signature scheme
  (timestamp + body, no separator); order creation requires `customer_details`
  with a customer id and phone, so we send our buyer id and a placeholder phone
  and no email or name; a real payment recorded a paid order, one grant and the
  20% fee split; a failed payment left the prompt locked. **Still open:** the
  dispute status names (no dispute seen yet) and whether production needs a real
  phone number.
- **Migration status:** `20261217000000_payment_gateway` is applied to the main
  Neon branch (owner approved 2026-12-16; no real orders existed).

## Prompt reporting (issue #17)

- `POST /api/me/reports` (`app/api/me/reports/route.ts`) through `withAuth`; logic
  in `lib/server/reports.ts`; pure validation and eligibility rules in
  `lib/reports/validation.ts` and `lib/reports/eligibility.ts`; form in
  `components/prompt-detail/report-listing.tsx`. Legacy browser-local demo
  reports are removed from `DemoProvider` and `prompy:demo:v1:reports` is
  deleted on mount.
- Eligible targets: publicly listed prompts, plus owner-archived paid prompts
  for which the caller holds an active entitlement; never the caller's own
  prompt. `revisionId` is pinned server-side from `decidePromptAccess`.
- Every report requires a reason from `ReportReason` (`broken`, `misleading`,
  `copied`, `unsafe`, `spam`, `other`) and written details (10 to 2,000 chars).
- Rolling 24-hour rate limits anchored to the first report in the window
  (timezone-independent, via `addToAnchoredWindow` in `lib/server/rate-limit.ts`):
  10 reports per user and 2 reports for the same prompt, committed atomically
  with the report row. Users see only whether they already have an open report
  on a listing (`viewer.hasOpenReport`), never report details or resolution notes.
- The staff moderation queue and resolution workflow live on `prompy_admin/` (issue #53, PR 79).

## Wallet (issues #92, #85)

- Tables `wallet` (two balances: `spend_minor`, never withdrawable, and
  `earnings_minor`) and append-only `wallet_entry` (signed paise, kind,
  reference, unique idempotency key). Migration `20261219000000_wallet_ledger`.
- The database keeps balances: only inserting an entry moves them; direct
  balance updates and entry edits or deletes are refused; only a `chargeback`
  may go below zero; each kind is tied to its balance and direction.
- `lib/wallet/rules.ts` (pure) and `lib/server/wallet/ledger.ts` (`applyEntry`
  in the caller's transaction, `getBalances`) are the only write path.
- **Top-up (#86).** Table `wallet_topup` (migration `20261219010000_wallet_topup`);
  its id is the order id sent to the gateway. Routes
  `/api/me/wallet/topups[/<id>[/confirm]]`, pages `/wallet` and
  `/wallet/topup/<id>`. The same webhook and `recordPayment` credit `spend` once;
  a lost dispute adds a `chargeback` entry. Limits: ₹10 to ₹50,000, 5 a minute,
  20 a day, and at most ₹1,00,000 of added money in a wallet, counting
  payments still open (`lib/wallet/topup.ts`). An unpaid top-up counts until the
  provider settles it; a start that failed is removed at once.
- Both wallet migrations are applied to the main Neon branch (2026-12-19, owner
  approved). PRs are stacked and merge in order: 75, 94, 95.
- **Buying (#87).** `POST /api/me/wallet/purchases` (`{promptId, priceMinor}`),
  `lib/server/wallet/purchase.ts`: one transaction debits the buyer (added money
  first, then earnings), credits the creator, records a paid order with provider
  `wallet` and a `wallet` payment, and grants access. The direct gateway purchase
  (`POST /api/me/checkout`, `payments/checkout.ts`) is removed; its status,
  confirm and webhook handlers stay for old orders.
- **Paid-listing limit (#88).** `lib/publishing/eligibility.ts` (rule) and
  `lib/server/paid-eligibility.ts` (counts): 50 stars from others on public
  prompts, or 5 approved public free prompts by default; admins change both on
  the admin Settings page (issue #136). The environment variables `PAID_MIN_STARS` and
  `PAID_MIN_PROMPTS` are no longer read, so the Settings page always shows what is enforced.
  The settings are read before a transaction opens and passed in, never fetched inside
  one. Checked when a price is first set and at submission; a
  prompt already sold as paid can still be updated.
- **Payout details (#89).** `payout_detail`: one row per creator, sealed with
  the app's `PAYOUT_PUBLIC_KEY` (AES-256-GCM key wrapped by RSA-OAEP, owner id
  bound in) plus a masked summary. The app cannot read it back; only the admin
  website has `PAYOUT_PRIVATE_KEY`. `PUT /api/me/wallet/payout-details`: needs
  earnings for a first save, a sign-in under an hour old, 5 saves a day.
- **Withdrawals (#90).** `withdrawal`; `POST /api/me/wallet/withdrawals` holds the
  amount with a `withdrawal_hold` entry. Minimum Rs 100, sales wait 7 days, debt
  from reversed payments is subtracted, one open request, 48 hours after details
  are replaced.
- **Admin (#93).** `/withdrawals` (queue, request, payout details),
  `/users/:id/wallet`, `/orders/topups`, eligibility on the user page. Staff act
  through `prompy_admin_approve_|reject_|pay_withdrawal` and
  `prompy_admin_reveal_payout`, all audited.

## Admin website (separate)

Admin and moderation tools are a separate website with its own login. It writes
to the same Neon database through a limited Postgres role (grants listed in
`prompy/docs/taxonomy-admin.md`) and writes an `audit_log` row with each change.
This app reads hubs and tags on every request, so admin changes show on the next
page load. Platform settings (issue #136): `platform_setting` holds eight adjustable limits (a NULL value means the built-in default in `lib/settings/definitions.ts`); admins edit them on the admin Settings page through `prompy_admin_setting_set`, and the member app reads them through `lib/server/settings.ts` with a 60-second cache and a fall back to the defaults. Schema changes come only from this repo. The plan and its security
model are in [admin-website-plan.md](admin-website-plan.md); issues #39 to #58.

**State after issue #40 (scaffold only):** `prompy_admin/` is its own npm
package (not a workspace) with the same stack and versions as `prompy/`
(Next.js 16, React 19, Tailwind 3, `node:test`), dev port 3100; CI uses Node 24 (the lockfile is written by npm 11, which npm 10 on Node 22 rejects). It shows one
page and reads no data: there is no staff sign-in yet (#42) and no database
role (#41), so do not attach a public domain before #42 and #43 land.

- `proxy.ts` runs on every request except static assets. It refuses to serve
  (503) when the environment is unsafe, then sets a per-request CSP nonce and
  `Cache-Control: private, no-store`. All pages render per request
  (`await connection()` in the root layout) because nonces need that. Inline
  `style` attributes are blocked by the CSP: use classes.
- `lib/security/headers.ts` holds the CSP builder and the static headers (HSTS,
  `nosniff`, `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex, nofollow`,
  `X-Frame-Options`, COOP, Permissions-Policy), applied by `next.config.ts`.
  `robots.txt` disallows everything.
- `lib/server/env-rules.ts` is the environment guard. `ADMIN_DB_ENVIRONMENT`
  must be `production` on the Vercel production environment and `test` on
  previews and local runs; anything else stops the site. It also refuses
  secret-looking `NEXT_PUBLIC_` variables. Names only, never values, in errors.
- `scripts/generate-client.mjs` (run by `postinstall` and `npm run db:generate`)
  copies `../prompy/prisma/schema.prisma` to `prisma/.schema.generated.prisma`
  (gitignored) and generates the Prisma client into `prompy_admin/lib/generated`.
  The package has no migrate scripts: schema changes come only from `prompy/`.
- Commands (run in `prompy_admin/`): `npm run dev`, `typecheck`, `test`, `build`.
- `docs/runbooks.md` and `docs/launch-checklist.md` (issue #58): the owner's runbooks (first
  superadmin, invites, rotating secrets, signing everyone out, Neon restore, a compromised account)
  and the launch checklist with its sign-off. `npm run check:headers -- <https address>` checks the
  security headers, CSP and robots on a running site (read only).
- Loading feedback: `app/(admin)/loading.tsx` (inside the page frame), a spinner on sidebar links
  (`useLinkStatus`), `components/submit-button.tsx` (disables and spins while sending; use it for every
  submit button) and `components/filter-form.tsx` (filters stay on the page). A test fails on a plain
  submit button or a `method="get"` form in a page.

- **Analytics (issue #98).** `/analytics` (admins and the superadmin) counts sign-ups, publishing, review
  results and stars from existing records on each load: no tracking yet. `lib/analytics/range.ts`
  (7, 30, 90 or custom UTC days, up to 366, with the period before), `lib/analytics/definitions.ts`
  (what each number means), `lib/server/analytics.ts` (queries; `load` turns a failed section into an
  error message, never a zero) and `components/analytics/` (range picker, trend chart, metric tile,
  not-available and failed states) are shared by the later analytics pages. Stars come from the view
  `admin_star_daily` (migration `20261219050000_admin_star_daily`).
- **Event collection (issues #99, #100), off by default.** `prompy/lib/analytics/catalog.ts` is the one list
  of events and fields; `prompy/docs/analytics.md` explains it. `POST /api/events` (open to signed-out
  visitors, always 204) runs `lib/server/analytics/collect.ts`; `record.ts` holds the rules it shares with
  the events the server sees itself, and `store.ts` the keys and writes.
- **Who sends events (issues #101, #102).** In the browser, `components/analytics/` and `lib/analytics/visit.ts`
  (page views, searches) and the copy button; the root layout loads the sender only while collection is on.
  On the server, `recordEvent` after a star, sign-in, submission or private-library change, and
  `recordSignupSource` when an account is created. Both run after the answer and swallow failures.
- **Test or live orders.** An app version from before the `environment` column saves orders as tests. Once
  payments are live, do not roll back past it, or real sales drop out of revenue.
- **Daily analytics job (issue #103).** `GET /api/internal/analytics-daily`, Vercel Cron at 02:00 UTC with
  `CRON_SECRET`, recorded in `cron_run` as `analytics-daily`. `lib/server/analytics/daily.ts` builds each day's
  totals into `analytics_daily`, catches up on missed days, and deletes raw events after 30 days, member days
  after 400 and each salt the next night.
- **Trending page (issue #127).** `/trending` (behind sign-in) reads `trending_rank`: one row per period
  (`week`, `month`) and ranked prompt (top 100), with `rank`, `prev_rank`, `score`, `stars`, `copiers`, `viewers`,
  a 14-day star `spark` and `computed_on`. `GET /api/internal/trending` (Vercel Cron 02:30 UTC, `CRON_SECRET`,
  recorded in `cron_run` as `trending`) rebuilds both periods through `lib/server/trending/refresh.ts`, one
  transaction per period under an advisory lock. Score and gate rules are pure in `lib/trending/rules.ts`; the
  page reads through `lib/server/trending/read.ts`, which joins back to `prompt` and applies the public listing
  rule again. "Hot right now" (`hot.ts`) is a star query over 48 hours cached for an hour with
  `unstable_cache`. Migration `20261224000000_trending_rank` also adds `star_created_at_idx`. No new env var.
- Bars and charts are SVG (`components/bar.tsx`, `trend-chart.tsx`): sizes are attributes, because the
  CSP drops an inline `style` when a page first loads. A test fails on `style={` in a page or component.

## Deploys

- `.github/workflows/deploy.yml` runs on every push to any branch, but **each
  site deploys only when its own folder changed**. A `changes` job compares the
  push with the branch's previous tip (for a new branch or a force push, with
  where the branch left `main`; if that fails, both deploy). Then:
  - `deploy` (the app, Vercel project "prompy", root directory `prompy`) runs
    only when something under `prompy/` changed.
  - `deploy-admin` (Vercel project for `prompy_admin`, with its own
    `VERCEL_PROJECT_ID` taken from the `VERCEL_ADMIN_PROJECT_ID` secret and
    its own `VERCEL_ADMIN_TOKEN`) runs
    only when something under `prompy_admin/` changed, or the app's
    `prompy/prisma/schema.prisma` (the admin Prisma client is generated from
    it). It runs `npm ci`, typecheck and unit tests before deploying, and
    until both secrets exist it only checks the code and prints a warning.
  - A push that touches neither (`context/`, docs, `CLAUDE.md`, the workflow
    itself) deploys nothing.
  Both jobs run `vercel pull`, `vercel build` and `vercel deploy --prebuilt`.
  Pushes to `main` deploy to production; other branches deploy previews.
- **Vercel's own Git deploys are switched off** for both projects
  (`"git": { "deploymentEnabled": false }` in `prompy/vercel.json` and
  `prompy_admin/vercel.json`), so the workflow is the only deployer. Before this,
  every push was built twice (once by the workflow, once by Vercel), and Vercel
  built the app on every push whatever folder changed. Creating the admin
  project: set its root directory to `prompy_admin`; the repository connection can
  stay, because its `vercel.json` stops Git-triggered builds.
- Because deployments are **prebuilt**, Vercel's **Redeploy** button does not work
  for them (it would reuse the old build and env). After changing an env var,
  re-run the workflow in GitHub Actions or push a commit.
- Vercel blocks deploys of commits whose author is not on the Vercel team, so
  check the git author before committing.
- Production domain: `https://www.prompy.tech`. Vercel redirects the apex to
  `www`, so `BETTER_AUTH_URL` must be the `www` origin and OAuth redirect URIs
  must be registered for `www` (for Google:
  `https://www.prompy.tech/api/auth/callback/google`). Source: project chat on
  2026-12-13; the domain itself is not in the repo.
- Vercel and Neon regions: **(unverified)**. Keeping them in the same region was
  recommended for speed on 2026-12-13.

## Environment variables (names only)

Set in `prompy/.env.local` locally and in Vercel (Production and Preview).
Template: `prompy/.env.example`.

| Name | Purpose |
| --- | --- |
| `DATABASE_URL` | Neon pooled connection (runtime) |
| `DIRECT_URL` | Optional direct connection for migrations (derived from `DATABASE_URL` if unset) |
| `BETTER_AUTH_SECRET` | Session signing secret, different per environment |
| `BETTER_AUTH_URL` | Public origin of the app (production: the `www` origin) |
| `BETTER_AUTH_TRUSTED_ORIGINS` | Optional extra allowed origins |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google sign-in |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | GitHub sign-in (one callback per GitHub app, so separate apps for local and production) |
| `BETTER_AUTH_API_KEY` | Better Auth Infra email templates and dashboard |
| `RESEND_API_KEY`, `EMAIL_FROM` | Alternative email delivery |
| `AUTH_RATE_LIMIT` | Set to `off` only for local load testing |
| `SHOW_SAMPLE_CONTENT` | Show seeded samples (default on in dev, off in production) |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Avatar uploads (PR #29); never `NEXT_PUBLIC_`. The key needs a Cloudinary role that can create and delete media; without it uploads fail with "The photo could not be uploaded" |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_AI_TOKEN` | Workers AI embeddings for hybrid search (issue #9, free plan); without both, search is keyword-only and says so |
| `SEARCH_SEMANTIC` | Optional; `off` forces keyword-only search |
| `CRON_SECRET` | Secret Vercel Cron sends to `/api/internal/search-index`, `/api/internal/analytics-daily` and `/api/internal/trending` (daily, `prompy/vercel.json`). Each run of that route (and of `npm run search:index`) is recorded in `cron_run` (issue #51); recording never fails the run |
| `PAYMENT_PROVIDER` | Gateway folder name (`cashfree`); unset keeps purchases closed |
| `PLATFORM_FEE_BPS` | Platform fee in basis points, 0 to 5000 (default 2000); a bad value turns payments off |
| `CASHFREE_CLIENT_ID`, `CASHFREE_CLIENT_SECRET` | Cashfree keys; server only, never `NEXT_PUBLIC_`; sandbox keys outside production |
| `CASHFREE_ENV` | `sandbox` (default) or `production`; production only on a production deployment |
| `PAYMENT_WEBHOOK_ALLOWED_IPS` | Optional comma-separated IP allowlist for the webhook route |
| `ANALYTICS_ENABLED` | `on` collects analytics events, on the Vercel production deployment only; unset keeps it off. Do not set before #103 and #108 are done |
| `PRIVACY_CONTACT_EMAIL` | Shared contact address shown on `/privacy`; unset shows that one will be added |
| `ANALYTICS_ALLOW_LOCAL` | `on` allows collection outside Vercel, for tests with a test database; ignored on Vercel |
| `SEARCH_ADMIN_SECRET` | Secret the admin website's server sends (POST) to the same route to run queued embeddings now; optional |
| `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` | GitHub Actions secrets for the deploy workflow |
| `VERCEL_ADMIN_PROJECT_ID`, `VERCEL_ADMIN_TOKEN` | GitHub Actions secrets: the admin website's Vercel project and its own Vercel token (issue #40). The admin job never uses `VERCEL_TOKEN`; `VERCEL_ORG_ID` is shared |

Admin website (`prompy_admin/.env.example`, set in its own Vercel project):

| Name | Purpose |
| --- | --- |
| `ADMIN_DB_ENVIRONMENT` | `production` or `test`; must match where the site runs (Vercel Production: `production`, Preview and local: `test`) |
| `DATABASE_URL` | Connection for the limited role `prompy_admin_site` (issue #41; used by staff sign-in from #42); Preview and local point at a Neon test branch, never production |
| `ADMIN_URL` | Public origin of the admin website, used in emailed links and as the trusted origin (https in production); falls back to Vercel's own URL variables on previews |
| `ADMIN_AUTH_SECRET` | 32+ random characters; signs the admin sign-in cookies (separate from the app's secret). Separate Production and Preview values |
| `RESEND_API_KEY` | Resend key that sends the sign-in codes, invites and resets (sending permission only) |
| `ADMIN_EMAIL_FROM` | The sender line, for example `Prompy Admin <no-reply@prompy.tech>`; the domain must be verified in Resend |
| `SEARCH_ADMIN_SECRET` | Same value as in the app's table above (issue #50); admin server only, 32+ characters. Needed, with `PROMPY_APP_URL`, for the Run now button; without them that button is switched off and nothing else changes |
| `PROMPY_APP_URL` | The main app's address, for example `https://www.prompy.tech` (https, or http only for localhost); where Run now sends its request |

Vercel also provides `VERCEL_URL` / `VERCEL_BRANCH_URL`, which previews use as
their auth origin.

## Common commands (run in `prompy/`)

| Command | What it does |
| --- | --- |
| `npm run dev` | Local dev server on port 3000 |
| `npm run typecheck`, `npm run build` | Type check, production build |
| `npm test` / `npm run test:db` | Unit tests / database integration tests |
| `npm run db:migrate:create -- --name <x>` | Write a migration without applying |
| `npm run db:migrate:deploy` | Apply migrations |
| `npm run db:drift` | Should print an empty migration |
| `npm run db:seed` | Seed hubs (`-- --samples --owner=<email>` for samples, `--remove-samples` to remove) |
| `npm run auth:set-role -- <email> admin` | Grant a role |

On the owner's Windows machine Node is installed with fnm and may not be on PATH
in non-interactive shells.

## Payment check (issue #56)

- `lib/server/wallet/settle.ts` asks the provider about unpaid top-ups: on
  `/wallet`, before refusing a top-up for lack of room, and daily from
  `GET /api/internal/payment-check` (Vercel Cron 01:00 UTC, `CRON_SECRET`).
- Admin website: `/orders/webhooks` lists `admin_webhook_log` (summary only).

## Member-site branding (issue #132)

Shared copy lives in `prompy/lib/brand.ts`; `components/ui/brand-mark.tsx` renders
the local toucan derivative with Next Image. Original owner-supplied artwork and
a 192px WebP live under `public/brand/`; `app/icon.png` (64px) and
`app/apple-icon.png` (180px) use Next.js file-based icon metadata. The fixed
light backing is the `--brand-logo-bg` token in both themes. The header, footer
and full loader share the mark. Full loaders and layout-matching skeletons
share `LoadingMessage`; existing status labels, skeletons and reduced-motion
behavior remain. No schema, dependency, environment or admin-site change.

## SEO (issue #19, 2026-12-22)

- `lib/seo/` holds the pure rules (site address and "production only" indexing,
  `pageMetadata`, JSON-LD builders, robots, sitemap, `llms.txt`, page copy, landing
  FAQ); `app/robots.ts`, `app/sitemap.ts`, `app/llms.txt/route.ts` and
  `app/opengraph-image.tsx` serve them; `lib/server/sitemap-source.ts` reads the public
  prompts, hubs, tags and creators with the same visibility rule as every public list.
- Guest preview: `lib/prompt-detail/guest-preview.ts` (the cut), `readPromptPreview`
  and the `guest` access decision in `lib/server/prompt-access.ts`, `GuestPrompt`
  component. No schema change, no migration, no new environment variable
  (`VERCEL_ENV` and `BETTER_AUTH_URL` decide the indexable address).
- Plan, owner steps and follow-ups: `prompy/docs/seo.md`.


## Header account identity (issue #137)

- `components/profile/use-account-profile.ts` loads the existing authenticated
  `GET /api/me/profile` into the member provider, scoped to the current verified
  session user. The response includes the server session's user ID; a mismatched
  client session cannot publish that identity. It aborts superseded requests,
  ignores callbacks retained by a previous account, hides another account's
  cached identity immediately and refreshes on window focus.
- The header renders that profile's avatar URL and @handle. Profile saves and
  successful avatar choices, uploads and resets ask the provider to refresh.
  Initial loading and failed profile reads use the session name; a background
  refresh retains the loaded identity until it completes. Failed images use an
  initial, and changing the avatar resets image failure state, including when
  returning to a previously failed image. No browser persistence, schema,
  dependency or environment change.
- Long usernames truncate with the full name on the menu button. Navigation
  folds at 1280px; phones hide the separate search shortcut (Explore stays in
  navigation), and screens at 360px or less keep an avatar-only account button.

## Creator example media (issue #140, 2026-12-23)

`DraftFields` includes `exampleImageUrl`, `exampleUrl` and `exampleKind`, stored in the existing `example.output_image_url`, `output_url` and `output_kind` columns. The editor reads these fields back, previews them with the public output renderers, and accepts image-only or link-only examples. Saving an older payload that omits media fields preserves them; explicit empty strings clear them. Other examples, generated dates and asset metadata are retained. URLs must be absolute HTTPS without credentials or whitespace and at most 2048 characters after normalization. No new schema, dependency, environment variable or admin permission is required. Published updates continue through the existing submission and review path; cards already select the first example image.

- PR #141 review follow-up (2026-12-23): example saves carry a revision-scoped example identity so repeated clearing never deletes a secondary row. Legacy omitted-media validation uses the effective stored output inside the save transaction. Editor code previews strip fences like public pages; discovery and trending images use quoted, escaped CSS URLs. User approved merging without the remaining database checks.

- 2026-12-24: While applying the approved output-media imports, longer update saves repeatedly returned a server error. Apply the existing 20-second creation transaction budget to complete update saves as well; retain owner locking and atomic writes. No migration. Verify by retrying the existing revisions through the normal creator and Admin workflow.
