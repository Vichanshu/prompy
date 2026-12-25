# Roadmap

Issues #1 to #20 on https://github.com/Vichanshu/prompy/issues. Status checked
against GitHub on 2026-12-13, after PRs #29, #30 and #31 merged.

**Done** = PR merged and issue closed. **In review** = PR open.
**In progress** = being built, no PR yet. **Not started** = no work yet.

## Phase 1: Core development

| # | Issue | Priority | Area | Status | PR |
| --- | --- | --- | --- | --- | --- |
| 1 | Implement Better Auth authentication | P0 | Backend, Security | Done | #24 (replaced #23; #21 closed unmerged) |
| 2 | Design database schema and models | P0 | Backend, Database | Done | #22 |
| 3 | Implement prompt discovery and browsing | P0 | Frontend, Backend | Done | #25 |
| 4 | Implement prompt details page | P0 | Frontend | Done | #27 |
| 5 | Implement prompt creation and editing | P0 | Full stack | Done | #26 |
| 6 | Implement categories, hubs and tags | P1 | Full stack | Done | #28 |
| 7 | Implement user and creator profiles | P1 | Full stack | Done | #29 |

## Phase 2: User features and discovery

| # | Issue | Priority | Area | Status | PR |
| --- | --- | --- | --- | --- | --- |
| 8 | Implement private prompt library | P1 | Full stack, Security | Done | #31 |
| 9 | Implement hybrid semantic search | P1 | Backend, AI | Done (PR #33 merged; migrations applied to production 2026-12-14) | #33 |
| 10 | Implement starring and starred prompts | P1 | Full stack | Done (`/api/me/stars`, star buttons, dashboard Starred; migration `20261214030000_star_rules`, applied to production 2026-12-14) | #36 |
| 11 | Implement prompt publishing workflow | P1 | Full stack | Done (PR #38 merged; migration `20261215000000_publishing_workflow` applied to production 2026-12-14 after a Neon snapshot; review decisions come from the admin website, #16) | #38 |
| 12 | Implement user dashboard | P1 | Frontend, Backend | Done (`/dashboard`; Starred goes live with #10, Purchases goes live with #15) | #35 |
| 13 | Implement responsive design and accessibility | P1 | Frontend | In review (PR #83; `main` merged in 2026-12-20: dark-mode colours moved to `theme.css`, prompt cards keep main's output images, header keeps both the #13 menu and the theme toggle) | #83 |
| 127 | Trending page: weekly and monthly chart, Hot right now | P2 | Full stack | Built on branch `trending-page`, not pushed yet ( migration `20261224000000_trending_rank` applied to the production branch 2026-12-21 (dry run rolled back first; no backup branch because the project is at its Neon branch limit; additive only: one table and one index); new cron route `/api/internal/trending` at 02:30 UTC). Not done: share-as-image (waits for #19), Creators on fire | - |
| 121 | Dark mode for the whole website | P2 | Frontend | PR open (light and dark themes from one token file, `styles/theme.css`; one shared `ThemeProvider`; header toggle; no migration) | #123 |

## Phase 3: Marketplace, administration and security

| # | Issue | Area | Status |
| --- | --- | --- | --- |
| 14 | Implement paid prompt access control | Backend, Security | Done (PR #64 merged; migration applied to production 2026-12-16) |
| 15 | Implement payment gateway integration | Backend, Payments | In review (Cashfree, sandbox; migration `20261217000000_payment_gateway` applied to the main Neon branch 2026-12-16 with the owner's approval; review follow-up migration `20261217010000_order_dispute_lost` is applied to a test branch; obtain the owner's approval and apply it to the main Neon branch before merging, since `recordPayment` selects `dispute_lost_at`) |
| 16 | Implement admin dashboard and moderation | Full stack | Not started here; planned as a separate website |
| 17 | Implement prompt reporting system | Full stack | In review (`POST /api/me/reports`, `report_guard` migration `20261217030000_report_rules`, real report form; staff moderation queue is in #53) |
| 18 | Implement reviewed and tested prompt labels | Full stack | Not started |
| 19 | Implement SEO and social sharing | Frontend, SEO | In review on branch `seo` (replaces the SEO part of PR #125): guests can browse, free prompts show their first half, robots, sitemap, canonicals, Open Graph, structured data, `llms.txt`, landing FAQ. Owner steps (Search Console, backlinks) and speed work are in `prompy/docs/seo.md` |
| 85 | Wallet: ledger and balances | Payments, Backend | PR 94 open (branch `wallet-ledger`; migration `20261219000000_wallet_ledger` applied to the main Neon branch with the owner's approval) |
| 86 | Wallet: top-up through the gateway | Payments | PR 95 open (branch `wallet-topup`; migration `20261219010000_wallet_topup` applied to the main Neon branch with the owner's approval) |
| 87 | Wallet: buy paid prompts with the balance | Payments | PR open (branch `wallet-purchase`, no migration) |
| 88 | Limit who can publish paid prompts | Full stack | Done (PR #113) |
| 89 | Creator payout details (manual payouts) | Payments, Security | In PR #114; its migration is applied to production |
| 90 | Withdrawal requests and manual payment | Payments, Admin | In PR #114 (migration `20261219050000_withdrawals` not yet on production) |
| 91 | Legal and gateway approvals before real money | Payments | Open |
| 119 | Verify creators with documents before withdrawals | Full stack, Security | Open (needs a plan and owner approval) |
| 93 | Admin: withdrawal requests, payout details and wallet views | Admin, Payments | Done (PR #114) |
| 92 | Wallet payments: plan and tracking | Payments | Approved 2026-12-19 |
| 20 | Set up CI/CD, testing and security checks | DevOps, Testing | Not started (only the deploy workflow exists) |

## Admin website (`prompy_admin/`, tracking issue #39)

Plan: [admin-website-plan.md](admin-website-plan.md), waiting for the owner's
approval. Issues created 2026-12-14 with the `admin-site` label, as sub-issues
of #39; parent roadmap item #16. #40 is built and in review; the rest are
**Not started**.

| # | Issue | Phase | Priority | Depends on |
| --- | --- | --- | --- | --- |
| 40 | Scaffold the prompy_admin app and its deploy | A Foundation | P0 | Built (PR 60 merged into `admin-website-plan`; reaches `main` with the deploy-by-folder PR). Needs the Vercel project, `VERCEL_ADMIN_PROJECT_ID` and env vars from the owner before it deploys |
| 41 | Least-privilege database role and admin views | A Foundation | P0 | Done (PR 63 merged; both migrations applied to production 2026-12-15 after a backup branch; the role has no password yet, the owner sets it in the Neon console when the admin site connects in #45) |
| 42 | Staff sign-in with mandatory two-factor | A Foundation | P0 | PR open (email-code two-factor through Resend, new `superadmin` role, invite-only). Migration `20261215030000_admin_staff_sign_in` applied to production 2026-12-15 after backup branch `backup-before-admin-sign-in-2026-12-15` (drift empty; role rights checked). Merge the PR, then the owner runs `admin:bootstrap` |
| 43 | Staff roles, permission checks and audited actions | A Foundation | P0 | PR open (permission table, `adminAction` wrapper, staff disable/revoke/new-invite, reviewers may review and take down). Migration `20261215040000_admin_permissions` applied to production 2026-12-15 after backup branch `backup-before-admin-permissions-2026-12-15` (drift empty, role rights checked) |
| 44 | Audit log viewer | A Foundation | P1 | PR open (audit page with filters and paging, staff sign-in tab, CSV export). Migration `20261215060000_admin_audit_viewer` (a view and four role-checking functions) applied to production 2026-12-15 after backup branch `backup-before-admin-audit-viewer-2026-12-15` (drift empty, grants checked). The PR is stacked on #47 until it merges |
| 45 | User directory and user details with login methods | B Users and content | P0 | PR open (directory with search and filters, user page, audited opens). Migration `20261215080000_admin_user_directory` (two views and one audit function) applied to production 2026-12-16 after backup branch `backup-before-admin-user-directory-2026-12-16` (drift empty, grants checked) |
| 46 | Ban, unban, sign out everywhere and role changes | B Users and content | P0 | PR open (ban with reason and end, unban, sign out everywhere, official mark; confirm pages with consequences). Role changes stay on the Staff page (superadmin). Migration `20261216010000_admin_user_actions` (four functions) applied to production 2026-12-16 after backup branch `backup-before-admin-user-actions-2026-12-16` (drift empty, grants checked) |
| 47 | Review queue to approve, request changes or reject prompts | B Users and content | P0 | PR open (queue and review pages on the admin site, diff for updates, duplicates, creator summary; old `/moderation` page removed). Migration `20261215050000_admin_review_views` (read-only views) applied to production 2026-12-15 after backup branch `backup-before-admin-review-views-2026-12-15` (drift empty, grants checked) |
| 48 | Prompt directory with takedown and restore | B Users and content | P1 | PR open (directory with search and filters, prompt page, takedown and restore confirm pages). Migration `20261216020000_admin_prompt_directory` (three read-only views) applied to production 2026-12-16 after backup branch `backup-before-admin-prompt-directory-2026-12-16` (drift empty, grants checked) |
| 49 | Manage hubs and tags | B Users and content | P1 | PR open (hubs page with add, edit, hide and delete-if-unused; tags page with same-address rename and delete-if-unused; migration `20261216040000_admin_hubs_tags` with two usage views and four audited functions, tested on a Neon test branch, applied to production 2026-12-16). Needs #43. |
| 50 | Embedding status, job queue and logs per prompt | C Search and jobs | P1 | PR open (Search index page with Status, Jobs and Log tabs, a daily-budget usage bar, re-index, retry failed and run now; per-prompt log and re-index on the prompt page; migration `20261216060000_admin_search_ops` with one view and one audited function, tested on a Neon test branch, applied to production 2026-12-16). Run now needs two settings on the admin site: `SEARCH_ADMIN_SECRET` and `PROMPY_APP_URL`. Needs #43. |
| 51 | Cron and background job run logs | C Search and jobs | P1 | Done (PR 76 merged) (new `cron_run` table with start, finish and prune functions; the search-index route and `npm run search:index` record every run; Cron and jobs page with a missed-run badge, run history, run detail and queue overview; migration `20261216070000_cron_run_log`, tested on a Neon test branch, applied to production 2026-12-16). Changes the main app's route, so apply the migration before merging. Needs #43. |
| 52 | Overview dashboard from real data | C Search and jobs | P1 | PR open (no migration: counts read the existing admin views; users, content, reports, search and jobs tiles, sign-in mix and status bars, a samples switch, role-based sections; every number tested against a direct SQL count) |
| 53 | Reports moderation queue | D Trust | P1 | Done (PR 79 merged) (migration `20261217010000_admin_reports_queue` applied to production 2026-12-17: queue, report page, resolve and bulk-dismiss functions; built against test reports, real ones arrive with #17) |
| 54 | Record prompt tests for Reviewed and Tested labels | D Trust | P2 | PR open (migration `20261217020000_admin_test_records` applied to production 2026-12-17: append-only test records, label views and one audited function; the app shows the labels with #18) |
| 55 | Orders, entitlements and purchase history | E Commerce | P1 | PR open (migration `20261217060000_admin_orders` applied to production 2026-12-18: orders list with status tabs and filters, order page with payments, refunds and webhook events, admin-only revoke with step-up, purchase history on the user page, sales on the prompt page, real overview tile) |
| 56 | Payment, refund and webhook logs | E Commerce | P1 | Partly done in PR #118 (webhook log, missed-payment check). Open: payment log page, reprocessing failed events |
| 57 | Security signals and staff sign-in monitoring | F Security | P2 | PR open (migration `20261218010000_admin_security` applied to production 2026-12-19: Security page with sign-in counts, needs-a-look list, active staff sessions with revoke by hierarchy, recent account and staff changes, sign-up bursts, address clusters, many-session accounts, lockout email alert, 180-day purge of sign-in records wired into the daily job) |
| 58 | Security review and production launch checklist | F Security | P0 | PR open (review kept as tests, runbooks and launch checklist in `prompy_admin/docs/`, header check script, production grants checked read-only; owner sign-off and the live domain still to do; also loading screens and pressed-button feedback across the admin site) |

## Analytics (tracking issue #96)

Plan: [analytics-plan.md](analytics-plan.md), approved 2026-12-19. In working order.

| # | Issue | Status |
| --- | --- | --- |
| 98 | Admin analytics: sign-ups, publishing and stars from existing data | Done (PR #115) (migration `20261219050000_admin_star_daily` applied to production 2026-12-19) |
| 97 | Keep sandbox orders out of revenue | Done (PR #115) (migration `20261219070000_order_environment` applied to production 2026-12-19); wallet test money has to be cleared before payments go live |
| 99 | Event catalog, tables and admin views | Done (PR #115) (migration `20261219080000_analytics_events` applied to production 2026-12-19) |
| 100 | Event collection endpoint | Done (PR #115); off until `ANALYTICS_ENABLED` is set (#108) |
| 101 | Page views, sessions and traffic sources | Done (PR #115); sends nothing until collection is on (#108) |
| 102 | Search, copy, star, sign-in and submission events | Done (PR #115); records nothing until collection is on (#108) |
| 103 | Daily totals job and data retention | Done (PR #115) (migration `20261220010000_analytics_first_week_copy` applied to production) |
| 108 | Privacy notice and switch-on checklist | Notice page and runbook built; waiting on the owner: legal advice, approving the text, a contact address, then switching on |
| 105 | Admin traffic, acquisition and engagement pages | Built (PR #120); migration `20261221000000_admin_analytics_today` applied to production |
| 106 | Admin discovery, prompt performance and health pages | Built; speed and error numbers wait for #104 |
| 104 | Page speed and error counts | Not started (needs #100) |
| 107 | Admin CSV export | Not started (needs #105) |

## Prompt curation (no GitHub issue yet)

Reviewer screen for prompts collected from open-licence sources, asked for by the
owner on 2026-12-21. Branch `reviewer-curation`.

| Part | Status |
| --- | --- |
| Staging table, views and functions (migrations `20261223000000_admin_curation` and `20261223010000_admin_curation_fixes`) | Built, tested on the Neon test branch; applied to production 2026-12-21 (the hub photos migration was left out on purpose) |
| `/curation` card screen (edit, tags, three buttons at the bottom), `/curation/batch` lists and the admin-only Publish button | Built |
| Copy and Try in Claude / ChatGPT / Perplexity / Grok buttons on the card, so reviewers can check real output | Built |
| `npm run curation:import` script for CSV or JSON files with a licence gate | Built; no source imported yet |
| Importers that fetch from GitHub or other sites, the "submit a repository" flow, a Curated badge on prompt pages | Not started |

## Known gaps on `main`

- Reports are real now (issue #17, `POST /api/me/reports`; the staff moderation queue and resolution workflow are issue #53, PR 79). Stars are
  real (issue #10); the dashboard's Purchases section reads only the database
  and says it is not connected yet.
- Creator and checkout pages still partly read `lib/catalog.ts`
  (profiles move to the DB in PR #29).
- Search is keyword-only and labelled so until issue #9 merges and the Cloudflare keys are set.
- Payments (issue #15) are built for Cashfree sandbox and stay closed until `PAYMENT_PROVIDER` and the Cashfree keys are set; the payout of creator earnings is not decided (the fee is a ledger only).
- The app connects as the database owner role, so the database cannot tell
  app queries from review functions: the review triggers stop mistakes, not a
  stolen app credential. A separate least-privilege app role is a follow-up.
- Review decisions (approve, request changes, reject, take down) exist only as
  database functions until the admin website (#16) calls them; until then a
  submitted prompt waits in review unless staff run the functions directly
  (`prompy/docs/review-admin.md`). The in-app `/moderation` page is still the old demo.

## Member-site branding

| # | Issue | Status |
| --- | --- | --- |
| 132 | Apply Prompy logo, slogan, and loader message | In review — PR [#133](https://github.com/Vichanshu/prompy/pull/133). Implemented and owner-reviewed on `codex/132-prompy-branding`; owner approved the commit. Validation is reported in the handoff; no production deployment or migration. |
| 136 | Admin: review prompts as users see them, and make per-user limits adjustable | Part 1 (review formatting) in progress on `136-admin-review-formatting`: the review page shows the prompt, examples and every output kind formatted, with a Raw text switch; no database change. Part 2 (platform settings) built on the same branch: table `platform_setting`, admin Settings page (admin and superadmin), the member app reads the live values. The migration `20261224010000_platform_settings` was tested on a local throwaway Postgres (Neon branch limit reached) and applied to production on 2026-12-22 with the owner's approval. Review-fix migration `20261224020000_platform_settings_fixes` awaits the owner's approval for production. |

## Header account identity

| # | Issue | Status |
| --- | --- | --- |
| 137 | Show the signed-in user's profile avatar and username in the header | User approved PR [#138](https://github.com/Vichanshu/prompy/pull/138) for merge on 2026-12-22; account identity review fixes verified before merge. |

## Output images in the creator editor

| # | Issue | Status |
| --- | --- | --- |
| 140 | Attach real output screenshots and demo links to saved examples | Implemented on `codex/output-example-media`; awaiting PR verification and approval before merge. No schema migration. Database integration checks require a configured Neon test branch. The eight source previews are prepared locally; live listing updates follow deployment. |

## Request a hub (no GitHub issue yet)

| # | Issue | Status |
| --- | --- | --- |
| - | Members request a new hub from the editor's hub picker; admins accept or decline on the Hubs page | Implemented on branch `hub-request`; tested on the Neon test branch; migrations `20261226000000_hub_requests` and `20261226010000_hub_requests_fixes` not applied to production; PR [#145](https://github.com/Vichanshu/prompy/pull/145) open. |

## Collections refresh

| # | Issue | Status |
| --- | --- | --- |
| 143 | Refresh Collections: replace sample-only sets with current, curated prompt collections | In review — PR [#144](https://github.com/Vichanshu/prompy/pull/144), branch `codex/143-refresh-collections`. Implemented and owner-reviewed on localhost:3000. Automatic topic-based membership, live counts and paginated results; original URLs retained. Typecheck, 427 unit tests, production build and two select-only database checks passed. Authenticated visual review performed by the owner; further design changes deferred. No migration, deployment or database write. |
