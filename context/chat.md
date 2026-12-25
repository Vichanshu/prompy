# Conversation digest

Dated summary of the project conversation (owner and Claude) and what was
decided. Times are UTC. Decisions are also in `decisions.md`.

## 2026-12-11

- **Product context shared.** The owner provided the full product spec (now in
  `context.md`). Name is Prompy, never the earlier working name.
- **Codebase comparison.** Prompy vs the old blue prototype (`blue_website_trial`,
  "Atelier AI"). Verdict: keep Prompy, retire blue. Blue sent paid text to the
  browser and invented ratings; worth borrowing were sort options, search
  suggestions, recently viewed and the publish wizard.
- **Roadmap.** The owner pasted a 20-item roadmap in three phases; it was created
  as GitHub issues #1 to #20 with labels. Issues were created under the
  `Vichanshu` GitHub account (the account connected to the project), while the
  owner also commits as `sahsudhanshu` locally.
- **Auth first.** Better Auth work started (issue #1). Admin and moderation
  screens were removed from this app; role and ban columns were kept for a
  separate admin site.
- **Data model.** Owner asked for requirements, schema and ER diagram first, then
  approved it ("go ahead and do the migration"). Built with Prisma on Neon on the
  `database-modelling` branch: PR #22.
- **Better Auth** implemented on the new schema: PR #23. The GitHub Actions deploy
  failed because the build needed `DATABASE_URL`; fixed by creating the Prisma
  client lazily and accepting a bare `BETTER_AUTH_URL`. GitHub sign-in added.

## 2026-12-12

- **Sign-in everywhere.** Owner: only the landing page and `/auth` are public;
  everything else redirects to `/auth`; remove "continue browsing publicly".
- **PR #24** opened as the clean replacement for #23; merge #24, close #23.
  PRs #22 and #24 merged.
- **Google OAuth** `redirect_uri_mismatch`: the production redirect URI was
  registered with `http` instead of `https`.
- **Issue #3 (discovery).** Plan first, approved, built: PR #25. Owner asked to
  drop Vitest (Node's built-in runner instead), split the large browse page, and
  remove all Claude attribution lines from the PR and commits. Merged.
- **Vercel author block.** The deploy after merging #25 failed because the
  commit author was not on the Vercel team. Rule: check the git author before
  committing.
- **Issue #5 (editor).** Plan approved, built: PR #26.
- Landing and home images switched from blue to black engravings, pushed to
  `main`.

## 2026-12-13

- **Sign-out 403 in production.** Cause: Vercel redirects to
  `https://www.prompy.tech` but auth trusted only the apex. Fix: set
  `BETTER_AUTH_URL` to the `www` origin. Vercel's Redeploy refused because the
  deployments are prebuilt; redeploy by re-running the workflow or pushing.
- **Google `redirect_uri_mismatch` again**, same cause: register
  `https://www.prompy.tech/api/auth/callback/google`.
- **Database speed.** Advice: same region for Vercel and Neon, Neon cold starts,
  pooled connection, fewer round trips, and cache public reads with tag-based
  revalidation on change. Not implemented.
- **Issue #4 (details page).** Plan approved; branch `prompt-detail-page`;
  PR #27 with a migration for model variants and output kinds. CodeRabbit's 8
  comments fixed, one follow-up migration. Both migrations applied to production
  after approval. Merged.
- **PR #26** CodeRabbit's 16 comments fixed (including two security fixes:
  chunked body-size limit, and no leaking of other users' private draft tags).
  Merge conflict resolved. Merged.
- `/moderation` 404s in the console were prefetches of a removed demo page.
- **Issue #6 (hubs and tags).** Plan included a table of how each earlier
  CodeRabbit bug class is avoided. The owner said the admin dashboard will be a
  separate website on the same Neon DB with its own login, so the in-app admin
  page was dropped. Built: PR #28, migration tested on a Neon test branch, then
  applied to production. Merged.
- **Issue #7 (profiles).** Owner asked for avatar on the right, details on the
  left, DiceBear Voxel Art avatars. Plan with 7 questions approved. Built:
  PR #29 (follow system, Cloudinary photo upload, username rules). Open; its
  migration awaits approval for production and Cloudinary env vars are needed.
- **Issue #8 (private library).** Plan approved; built on branch
  `private-prompt-library`; PR #31 merged. PR #29 (profiles) also merged.
- **Context folder.** Owner asked for a `context/` folder holding all project
  context and rules so future work can start from the repo. This folder.
- **Context as a standing task.** Owner asked that `context/` be updated every
  time anything changes. Made it rule 4 in `rules.md`, added a PR template
  checklist and a root `CLAUDE.md`.

## 2026-12-14

- **Issue #9 (hybrid search).** Plan doc written first. Owner asked for a
  production-grade algorithm: weighted Reciprocal Rank Fusion chosen. Owner ruled
  out paid embedding models; plan moved to Cloudflare Workers AI's free plan, then
  to Qwen3-Embedding-0.6B (owner's suggestion, higher benchmark score than bge-m3)
  with bge-m3 as fallback. Owner asked that users never see which model embedded
  a prompt while the admin website can. Plan approved; built on branch
  `hybrid-search`, migration tested on a Neon test branch. Needed from the owner:
  Cloudflare account ID and Workers AI token, `CRON_SECRET`, and approval before
  the migration reaches production. Found while testing: production is missing
  migration `20261213040000_follow_count_lock_order` from PR #29.
- Owner asked whether uploads are embedded (yes, on publish as public, via
  triggers and the job queue), why two vectors per prompt (so the bge-m3
  fallback has vectors of its own model to compare with), and when the cron runs
  (00:30 UTC daily). Owner asked that the admin panel can see all embedding jobs
  and logs and trigger embedding: added an embedding log, a jobs view, re-index
  and retry functions and an admin "run now" route.
- Owner approved the production migration. Applied
  `20261213040000_follow_count_lock_order`, `20261214000000_hybrid_search` and
  `20261214010000_search_admin` to production (drift empty; 10 search rows and
  10 embedding jobs queued). A Neon backup branch was taken first. The admin
  role does not exist yet, so the admin grants wait for the admin website.
- CodeRabbit left 16 comments on PR 33 (2 major, 13 minor, 1 trivial); owner
  asked to evaluate and fix. All 16 were valid and fixed, with regression tests.
  The owner has set the search env vars in Vercel.
- PR 33 merged. Production had no results for searches because all 10
  published prompts are seeded samples, which production hides by design;
  owner advised to keep `SHOW_SAMPLE_CONTENT` off in production and test
  locally or on Preview. Owner asked why searching reloads the whole page:
  switched the form to `next/form` so only the results column re-renders.
- Issue #12 (user dashboard) started. Owner asked to check what exists, plan
  the rest production-grade, and make sure visitors to a creator's page see
  only public information (name, followers, stars, published work) and never
  owner controls such as Edit profile. Plan doc shared in the thread. Built
  `/dashboard` (overview plus Private, Drafts, Published, Starred, Purchases),
  moved the library into it with redirects, added a "View as visitor" preview
  and a following count on creator pages. No migration. Tested on Neon test
  branch `creator-dashboard`.
- Issue #10 (starring) started. The plan was refreshed against PR 35 (the
  dashboard already lists real stars) and shared. Owner's answers: creators may
  star their own prompts; old browser stars are cleared; 60 star changes a
  minute; samples can be starred and must all belong to one profile; a banned
  creator's prompts are unlisted everywhere; Starred shows in the dashboard and
  the profile tab; only counts are public. Owner approved one "Prompy Samples"
  profile for all samples. Built on branch `starred-prompts` (from
  `creator-dashboard`, still open), migration `20261214030000_star_rules`
  tested on Neon branch `starred-prompts`. Production needs the owner's OK for
  the migration (after `20261214020000_search_review_fixes`) and for running
  the sample seed, which moves the 10 production samples to the new profile.
- PR 36 (starring) opened; CodeRabbit left 10 minor comments, all valid and
  fixed (unstar lock order, one-snapshot star state, preview shows no personal
  stars, Starred lists refresh, seed email clash message, live region, docs,
  minute-safe test). PR 35 (dashboard) merged; PR 36 retargeted to `main` and
  checked against it: the Starred section, its count, star totals and routes
  all use the shared listing rule.

- 2026-12-14: PR 36 merged after PR 35. Owner asked to check the two fit
  together. Checked on `main`: dashboard Starred list and its count, creator
  star totals, the profile Starred tab, home and creator cards, and the visitor
  preview all use the same listing rule (public, published, owner not banned);
  typecheck and 137 unit tests pass. Only gap: the roadmap still said #10 was
  in review and that stars were browser demo data; fixed.

- Issue #11 (publishing workflow) started in its own thread. Plan doc shared;
  owner approved all seven recommended answers: rejection is final, price
  changes on live prompts go through review, reviewers are `admin` users,
  owners restore their own archives, notes are in-app only, 20 submissions a
  day and 10 waiting, paid prompts need a public preview. Built with migration
  `20261215000000_publishing_workflow` (tested on Neon test branch
  `creator-dashboard`); review decisions are database functions for the admin
  website. The seed script and tests now publish through submit and approve.
  PR 38 opened. Owner approved the production migration: a Neon snapshot was
  taken first (the project is at its 10-branch limit), then
  `20261215000000_publishing_workflow` was applied; drift empty.
- CodeRabbit left 11 comments on PR 38; owner asked to verify and fix the valid
  ones. Fixed 9: the editor locks while submitting, the Drafts tile note counts
  only Drafts, the approve note is documented as `note_to_author`, staff
  takedowns freeze editing and submitting (withdraw and discard stay), saves
  carry the version id (409 if another update is open), saving an update keeps
  its other examples, and the daily submit count is checked and added inside
  the submission (a retry of a submitted version is never refused). Left as a
  known gap: the staff marker, which only a separate least-privilege app
  database role can enforce. Owner then ruled that buyers keep access to a
  paid prompt its owner unlists while nobody else sees it; built in PR 38.
- Owner asked for a complete, secure plan for the admin panel in a new
  `prompy_admin/` folder next to `prompy/`, including user details and login
  method, ban/unban, embedding logs per prompt, cron job logs, prompt
  accept/reject, purchase history and payment logs, plus whatever else the
  project needs, with every issue created. Plan written to
  `context/admin-website-plan.md`; tracking issue #39 with sub-issues #40 to
  #58 (labels `admin-site`, new `P2`). Found while planning: nothing records
  cron runs today (issue #51 adds a `cron_run` table), and the admin role
  `prompy_admin_site` still does not exist (issue #41). Eight open questions
  with recommended answers are in the plan and on #39.
- Owner set the admin roles: Prompy's three roles `user`, `reviewer` and
  `admin`, and the reviewer reviews prompts. The plan's four staff roles were
  replaced: reviewers get the review queue, takedowns, reports and test
  records; admins get everything. The role is read from `user.role` on every
  request. Issues #39 and #42 to #58 updated; #47 now includes the migration
  that lets reviewers decide reviews.

## 2026-12-15

- Issue #40 (admin scaffold): plan shared with six questions; owner approved it
  with the recommended answers (standalone package, reuse the app's colours and
  fonts, one long-lived Neon test branch for previews, no public domain before
  #42, typecheck and tests in the admin job only, merge PR 59 first). PR 59 was
  still open, so the branch `admin-scaffold` is stacked on `admin-website-plan`.
  Built `prompy_admin/`: nonce CSP and security headers, the environment guard,
  the Prisma client generated from the app's schema, one honest overview page,
  error, loading and not-found pages, 12 unit tests, and the admin deploy job.
  Checked on a running server: headers, nonces on every script tag, 503 for a
  preview pointed at the production database and for an unset variable. Needs
  from the owner: the second Vercel project (root directory `prompy_admin`,
  Deployment Protection on previews), the GitHub secret
  `VERCEL_ADMIN_PROJECT_ID`, and the Neon test branch for previews.
- PRs 59 and 60 were merged 32 seconds apart. PR 60's base was still
  `admin-website-plan`, so the scaffold landed on that branch and `main` had no
  `prompy_admin/`. A plain merge would conflict because PR 59 was squash-merged;
  resolved by merging `admin-website-plan` into a branch cut from `main`, taking
  the branch's side for `chat.md`, `decisions.md` and `roadmap.md` (checked: tree
  identical to the branch). Owner asked why a commit deploys twice (found: the
  workflow and Vercel's Git integration both deploy) and then asked that each
  site deploy only for changes in its own folder. Path filters now gate both
  jobs, and Vercel Git auto-deploy is off for both projects through `vercel.json`.
  Owner is creating the admin Vercel project with root directory `prompy_admin`.
- The admin deploy failed at `vercel pull` with "Project not found". Owner is
  creating a separate Vercel token scoped to the admin project, so the admin job
  now uses a new GitHub secret `VERCEL_ADMIN_TOKEN` (no fallback to
  `VERCEL_TOKEN`) and skips the deploy with a warning until it and
  `VERCEL_ADMIN_PROJECT_ID` both exist.

## 2026-12-15 (issue #41, admin database role)

- Owner asked what #41 is for, then what the admin role can access, then asked
  that it also read the payment log. Agreed: read-only through views, no raw
  tables or webhook payloads, reviewers cut off at the site layer.
- Owner asked for the plan and the build in one go. Built migration
  `20261215010000_admin_database_role`, `prompy/docs/admin-database.md` and
  `tests/integration/admin-role.test.ts` (47 checks that connect as the role).
  Found along the way: the local `.env.local` `DATABASE_URL` points at the
  production branch, so tests and migrations were run with `DATABASE_URL`
  set to the Neon test branch `starred-prompts` (the migration before it,
  `publishing_workflow`, was applied there first). Neon's owner role cannot set
  superuser-level role attributes, so the migration relies on `CREATE ROLE`
  defaults and a test checks them. `prompy_search_refresh` was open to PUBLIC;
  now revoked. Production is not touched: it awaits the owner's approval, then
  the owner sets the role's password in the Neon console.
- CodeRabbit reviewed PR 63 (4 comments). Fixed: switch-off procedure now also
  terminates open connections; `refunded_minor` counts processed refunds only
  (pending shown apart); the search re-index and retry run through audited
  admin-only wrappers (the role has no `INSERT` on `audit_log`). Not fixable in
  a function: a caller that rolls back loses the body-read audit row; the admin
  site must call it in autocommit. Owner chose to accept this for now (option A)
  and revisit a committed access ticket with #43.
  Done as migration `20261215020000_admin_database_role_review_fixes`. The
  earlier test branch `starred-prompts` had been deleted, so a new Neon test
  branch `admin-database-role` (from production) was created and both migrations
  applied to it from scratch.
- PR 63 merged. With the owner's approval, both migrations were applied to
  production on 2026-12-15 after the backup branch
  `backup-before-admin-role-2026-12-15`. Checked on production: `db:drift` empty;
  the role cannot log in, has no special rights, reads exactly the 15 listed
  views and tables, writes nothing, reads none of `account`, `session`,
  `verification`, `rate_limit`, the body tables or `payment_webhook_event`;
  `prompy_search_refresh` is closed to PUBLIC; the app answers 200.
  Still to do by the owner: set the role's password in the Neon console and put
  the connection string in the admin Vercel project (steps in
  `prompy/docs/admin-database.md`).

## 2026-12-15 (issue #42, staff sign-in)

- Owner changed the plan: two-factor by **email code** for all staff (no
  authenticator app), Better Auth, secure; the owner's own account is the
  **superadmin**, who alone can set who is a reviewer or admin. Cloudflare
  Email Sending needs the Paid plan, so mail goes through **Resend** from
  `no-reply@prompy.tech` (domain verified by the owner).
- Built on branch `admin-staff-sign-in`: migration
  `20261215030000_admin_staff_sign_in` (eight `admin_*` tables, `superadmin` in
  the role checks, staff views, audited invite/role/remove functions, narrow
  grants), the admin site's sign-in, code, invite, reset, step-up and staff
  pages, `proxy.ts` gating, 46 unit tests and 23 end-to-end tests (also run as
  the limited role). Not applied to production yet.
- The main app already sends verification and reset email through Resend; it
  only needs `RESEND_API_KEY` and `EMAIL_FROM` set in its Vercel project.
- With the owner's approval the #42 migration was applied to production on
  2026-12-15 after the backup branch `backup-before-admin-sign-in-2026-12-15`.
  Checked: `db:drift` empty; the admin role writes exactly the eight `admin_*`
  tables and nothing else, reads none of `account`, `session`, `verification`,
  `rate_limit`, the body tables, the webhook table or `audit_log`, and runs
  exactly the 11 listed functions; one verified, unbanned superadmin exists.
  Still to do by the owner after the merge: `npm run admin:bootstrap`.

## 2026-12-15 (issue #43, permissions)

- #42 merged. Owner approved the #43 plan with the recommended answers:
  reviewers can review and take down (admins restore), staff management stays
  with the superadmin, nobody reviews their own prompt.
- Built on `admin-permissions`: the permission table and its action x role
  tests, the `adminAction` wrapper (with a test that no admin Server Action
  skips it), the Staff page actions on top of it plus switch off/on, sign out
  everywhere and send a new invite, and migration
  `20261215040000_admin_permissions` (tested on a Neon test branch, not applied
  to production).
- With the owner's approval the #43 migration was applied to production on
  2026-12-15 after the backup branch `backup-before-admin-permissions-2026-12-15`.
  Checked: no drift; the admin role runs exactly the 14 listed functions (the
  three new ones included, none open to PUBLIC), writes no table outside the
  `admin_*` login tables, and the review check accepts reviewers.

## 2026-12-15 (issue #47, review queue)

- #43 merged and applied. Owner approved the #47 plan with the recommended
  answers (no emailed code for reject, in-house line diff, show copies, remove
  the demo `/moderation` page).
- Built on `admin-review-queue`: queue (`/review`) and review page
  (`/review/<version>`), the three decisions through `adminAction`, five
  read-only views (migration `20261215050000_admin_review_views`), unit tests for
  the diff, filters, cursor and forms, and end-to-end tests of the queue and
  every decision path on a Neon test branch. The migration is not applied to
  production yet.
- With the owner's approval the #47 migration was applied to production on
  2026-12-15 after the backup branch `backup-before-admin-review-views-2026-12-15`.
  Checked: no drift; the five views are readable by the admin role and writable
  by nobody; no secret table is readable; no sensitive-looking column in the
  views; the role still writes only the `admin_*` tables. One real version was
  waiting in the review queue.

## 2026-12-15 (issue #44, audit viewer)

- #47 applied to production; its PR (#68) was still open, so #44 was branched
  from it and opened against that branch. Owner approved the #44 plan with the
  recommended answers (SQL-enforced reviewer scope, server-action CSV, hide
  secret-looking keys, leave the 180-day purge to #57).
- Built on `admin-audit-viewer`: `/audit` (filters, paging, details, trail links),
  the staff sign-in tab, CSV export, migration `20261215060000_admin_audit_viewer`
  and tests (unit, plus end-to-end on a Neon test branch). Not applied to
  production yet.
- With the owner's approval the #44 migration was applied to production on
  2026-12-15 after the backup branch `backup-before-admin-audit-viewer-2026-12-15`.
  Checked: no drift; the four audit functions are runnable by the admin role,
  none open to PUBLIC, all with a pinned search path; the role cannot read or
  write `audit_log` and cannot read `admin_audit_log`; it still writes only the
  `admin_*` tables.
## 2026-12-15 (issue #47, code review fixes)

- CodeRabbit comments on #68 were checked against the code; all six held and
  were fixed: decisions bound to the loaded submission (new migration
  `20261215070000_admin_review_decision_binding`), full text of both versions
  when a diff is too long, messages for generic failures, price warning only when
  the price really changes, own-key message lookups, and the archived-prompt
  wording. The queue tests now follow cursors. The new migration is not applied
  to production yet.
- With the owner's approval migration `20261215070000_admin_review_decision_binding`
  was applied to production on 2026-12-16 after the backup branch
  `backup-before-admin-review-binding-2026-12-16` (the oldest backup,
  `backup-before-hybrid-search-2026-12-14`, was deleted to stay under Neon's
  branch limit). Checked: no drift; the role runs the three bound wrappers and no
  longer the unbound `prompy_review_*` functions; none open to PUBLIC; search
  paths pinned; the role still writes only `admin_*` tables.

## 2026-12-16 (issue #45, user directory)

- #44 was merged (with the #47 review fixes). The binding migration for #47 was
  applied to production after a backup; the oldest backup branch was deleted to
  stay under Neon's branch limit.
- Owner approved the #45 plan with the recommended answers. Built on
  `admin-user-directory`: `/users` (search, filters, paging), `/users/<id>` (account,
  login methods, sessions, follows, prompts by status, purchases, audit links),
  migration `20261215080000_admin_user_directory` and tests. Not applied to
  production yet.
- With the owner's approval the #45 migration was applied to production on
  2026-12-16 after the backup branch `backup-before-admin-user-directory-2026-12-16`
  (the oldest backup, `backup-before-star-rules-2026-12-14`, was deleted to stay
  under Neon's branch limit). Checked: no drift; the two new views are readable
  and not writable by the role; the audit function is runnable by the role, not
  by PUBLIC, search path pinned; no email, password, token or hash column in the
  new views; no secret table readable; the role still writes only `admin_*`.

## 2026-12-16 (issue #46, member actions)

- #45 merged and its migration applied to production after a backup (the
  oldest backup, `backup-before-star-rules-2026-12-14`, was deleted for room).
- Owner approved the #46 plan with the recommended answers. Built on
  `admin-user-actions`: ban, unban, sign out everywhere and the official mark on
  the user page, with confirm pages that state the consequences; migration
  `20261216010000_admin_user_actions` and tests (unit, database, and a main-app
  sign-in test for the ban message and expiry). Not applied to production yet.
## 2026-12-15: Paid prompt access control (issue #14)

- Audit found the paid lock already enforced at the data boundary (#27, #38);
  gaps were around it: no single access service, nothing stopping an order being
  marked paid without a payment, no grant/revoke interface for the webhook, no
  audited staff path, error logs that could echo prompt text, a preview that could
  copy the prompt, and a checkout page reading the sample catalog.
- Owner approved the plan with one change: no refunds at all, so there is no
  `refunded` state; revocation only for chargeback, fraud or staff. Staff may read
  paid text through an audited database function. Unlock links to an honest
  checkout page. No separate text endpoint. App DB role is a later follow-up.
- Owner asked that the work happen in the local folder itself, not a separate
  worktree; it moved to branch `paid-prompt-access` there.

## 2026-12-16: PR 64 review fixes (issue #14)

- Merged the admin site work from main into PR 64 and resolved the `context/` conflicts.
- Fixed the CodeRabbit comments: the preview-copy check runs only for paid drafts and skips an oversized body; one visibility reading decides both who may see a listing and which version they see; a revoked entitlement must carry a reason; an order's buyer may be cleared only when the account is deleted.
- The #41 admin test fixture now pays an order through a captured payment, because the database refuses an order inserted as `paid`.
- Owner approved the production migration. Neon's snapshot and branch limits were both full, so no backup branch was made; production had no orders, payments or entitlements, and the restore point is 2026-12-16 02:14 UTC (Neon point-in-time restore). `20261216000000_entitlement_rules` was applied with `prisma migrate deploy`; drift is empty.

## 2026-12-16: Payment gateway integration plan and build (issue #15)

- Owner asked for the plan first, with clean, modular, secure code, built in the local folder. Owner then chose **Cashfree** instead of Razorpay (test mode for now) and asked for a design where the gateway can be swapped; after discussing the official SDK, chose to use it (`cashfree-pg`, pinned) behind a provider interface. Owner approved the plan on 2026-12-16.
- Built: provider-neutral payments layer, Cashfree adapter, checkout, verified webhook, confirm path, return page, Purchases tab live, migration `20261217000000_payment_gateway`. Applied first to a Neon test branch, then to the main branch with the owner's approval the same day.
- Checked: typecheck, unit tests, payments and full database tests on the test branch, build, drift. A sandbox end-to-end run needs the owner's Cashfree sandbox keys in `prompy/.env.local` (never in chat).
- Sandbox run done: a ₹600 test purchase paid, fee split 20/80 recorded, one access grant; a failed ₹900 attempt stayed locked. Cashfree needs a customer id and phone, fixed in code. Owner approved applying the migration to the main Neon branch.
- Open (older note, mostly resolved): confirm the signature scheme, phone requirement, failed-payment error path and dispute status names in the sandbox; payouts of creator earnings are undecided.
- With the owner's approval the #46 migration was applied to production on
  2026-12-16 after the backup branch `backup-before-admin-user-actions-2026-12-16`.
  Production already had the entitlement rules migration from #14, so `main` was
  merged into the branch first to match the migration folder. Checked: no drift; the
  four functions are runnable by the admin role, none open to PUBLIC, search paths
  pinned; the internal helper is not runnable by the role; no secret table readable;
  the role still writes only `admin_*`.

## 2026-12-16 (issue #46, code review fixes)

- CodeRabbit's three comments on #71 were checked against the code and all held:
  the sign-out page promised immediate sign-in for a banned member; a staff
  account's admin-site sessions survived a sign-out and a re-ban over an expired
  ban (the existing trigger fires only on a change of role, banned or email); and an
  old unban confirmation could clear a ban another admin had replaced. Fixed with a
  new migration `20261216030000_admin_user_actions_review_fixes` and tests. The new
  migration is not applied to production yet.
- With the owner's approval the #46 review-fix migration
  `20261216030000_admin_user_actions_review_fixes` was applied to production on
  2026-12-16 after the backup branch `backup-before-admin-user-actions-fixes-2026-12-16`.
  Only that migration was pending (production also has #48's, which this branch's
  folder lacks). Checked: no drift; the ban and sign-out functions delete admin-site
  sessions; the admin role runs the bound unban and the ban-version function and no
  longer the unbound unban; none open to PUBLIC; search paths pinned; no secret table
  readable; the role still writes only `admin_*`.

## 2026-12-16 (issue #48, prompt directory)

- #46 (member actions) was applied to production after a backup; `main` was
  merged into its branch because production already had the entitlement rules
  migration from #14. Neon's old backups had cleared by themselves, so no branch
  was deleted for room.
- Owner approved the #48 plan with the recommended answers. Built on
  `admin-prompt-directory` (from `main`): `/prompts`, `/prompts/<id>` and the
  takedown and restore confirm pages, migration
  `20261216020000_admin_prompt_directory` and tests. The takedown and restore
  functions already existed. Not applied to production yet.
- With the owner's approval the #48 migration was applied to production on
  2026-12-16 after the backup branch `backup-before-admin-prompt-directory-2026-12-16`.
  Production already had #46's migration, which this branch's folder does not
  have yet; only the #48 migration was pending. Checked: no drift; the three views
  are readable and not writable by the admin role; no email, password, token, hash
  or body column in them; no secret table (including the report and review decision
  tables) readable; the role still writes only `admin_*`.

## 2026-12-16 (issue #48, code review fixes)

- CodeRabbit's three comments on #72 were checked against the code and all held:
  a takedown accepted an archived prompt (so a stale form could turn an owner's
  archive into a staff takedown or replace the first reason); a restore could clear
  a takedown applied after the page loaded; and the test fixture URL was not checked
  against the production endpoint. Fixed with migration
  `20261216050000_admin_prompt_directory_review_fixes` (not applied to production
  yet), tests, and the guard applied to every integration test.
- With the owner's approval the #48 review-fix migration
  `20261216050000_admin_prompt_directory_review_fixes` was applied to production on
  2026-12-16 after the backup branch `backup-before-prompt-directory-fixes-2026-12-16`.
  Checked: no drift; takedown requires a published prompt; the admin role runs the
  takedown-version and bound-restore functions and no longer the unbound restore;
  none open to PUBLIC; search paths pinned; no secret table readable; the role still
  writes only `admin_*`.
## 2026-12-16 (issue #49, hubs and tags)

- Planned #49 with the owner and got approval with the recommended answers:
  delete needs a fresh code; admins cannot create tags or change a tag's kind;
  hub pictures are a fixed list of the four shipped files (uploads would need a
  main-app change and a new upload path, left for later); the same-address rule for
  tag renames is copied from the main app and tested against its own file.
- Built the hubs and tags pages, the usage views and four audited functions
  (migration `20261216040000_admin_hubs_tags`). Tested on the Neon test branch; not
  applied to production yet.
- With the owner's approval the #49 migration `20261216040000_admin_hubs_tags` was
  applied to production on 2026-12-16 after the backup branch
  `backup-before-admin-hubs-tags-2026-12-16` (the owner chose to delete the old
  `backup-before-admin-user-directory-2026-12-16` branch to stay under Neon's
  10-branch limit). Checked: no drift; the four functions are SECURITY DEFINER with a
  pinned search path, runnable by the admin role and not by PUBLIC; the two usage
  views are readable and not writable (8 hubs, 34 tags); the role has no direct write
  on `hub` or `tag`, still writes only `admin_*`, and reads no secret table.

## 2026-12-16 (issue #50, search operations)

- Planned #50 with the owner and got approval, with one addition from the owner: the
  daily embedding budget is shown as a usage bar like AI apps use, filling with use
  and shifting from green through amber into deepening reds as it nears full.
- Built the Search index page (Status, Jobs and Log tabs, filters, usage bar), the
  re-index, retry failed and Run now actions, and the per-prompt log and re-index on
  the prompt page (migration `20261216060000_admin_search_ops`). Tested on the Neon test
  branch; not applied to production yet. Run now needs `SEARCH_ADMIN_SECRET` and
  `PROMPY_APP_URL` set on the admin site by the owner; it is switched off, with a note,
  until then.
- With the owner's approval the #50 migration `20261216060000_admin_search_ops` was
  applied to production on 2026-12-16 after the backup branch
  `backup-before-admin-search-ops-2026-12-16` (the owner chose to delete the old
  `backup-after-entitlement-rules-2026-12-16` branch to stay under Neon's 10-branch
  limit). Checked: the log-run function is SECURITY DEFINER with a pinned search path,
  runnable by the admin role and not by PUBLIC; the budget view is readable, not
  writable, and shows only the count and day start; the role still cannot read
  `api_rate_limit` directly; the existing re-index and retry wrappers still run and
  the underlying search functions do not; the role writes only `admin_*` and reads no
  secret table. The drift check on this branch also listed a `purchase_order` index
  from the payment gateway migration (`20261217000000_payment_gateway`), which is on
  production but not in this branch's folder; it is not part of #50.

## 2026-12-16 (issue #50, code review fixes)

- CodeRabbit's four comments on PR 74 were checked against the code and all held:
  the prompt page's re-index button posted an extra `back` field that the strict form
  schema refused, so every click failed (my tests called the server code directly and
  missed the form); `finish` added `?notice=` to addresses that already had a query
  string, so several redirects lost their message; the prompt page did not know the
  `reindexed` notice; and the log search matched the address only although it says
  title or address. Fixed without a migration (the title match reads the existing
  status view), with tests that build each form's fields the way the page does.
## 2026-12-16 (issue #51, cron and job run logs)

- Planned #51 with the owner and got approval with the recommended answers: the
  missed-run badge counts only scheduled runs and is neutral until the first one is
  recorded; the page is admin-only and read-only with a new `jobs.view` permission;
  apply the migration to production before merging (this one also changes the main
  app's route; if the code merged first, logging would fail quietly and the cron would
  still run); only the red badge for now, no alert emails.
- Built the `cron_run` table and functions, the route and script instrumentation, the
  views and the Cron and jobs page (migration `20261216070000_cron_run_log`). Tested on
  the Neon test branch; not applied to production yet. This will also show whether
  Vercel's daily cron actually fires.
- With the owner's approval the #51 migration `20261216070000_cron_run_log` was
  applied to production on 2026-12-16 after the backup branch
  `backup-before-cron-run-log-2026-12-16` (the owner chose to delete the older
  `backup-before-admin-user-actions-2026-12-16` branch to stay under Neon's 10-branch
  limit). Checked: the three cron functions are SECURITY DEFINER with a pinned search
  path and are runnable by nobody but the owner (not the admin role, not PUBLIC); the
  admin role has no direct access to `cron_run` or `job_outbox`; the two views are
  readable and not writable (the queue view shows kind, state, counts and times only);
  all seven CHECKs exist; the role still writes only `admin_*` and reads no secret
  table. The first drift check hit a transient connection error and was rerun: the only
  difference is the payment gateway migration's `purchase_order` index, which is on
  production but not in this branch's folder.

## 2026-12-17 (issue #52, overview dashboard)

- PR 76 (#51) had a merge conflict with `main` after #50 merged; resolved by keeping both
  sides (sidebar, permissions, docs), checked on the test branch, and answered four
  CodeRabbit comments (badge rule wording, strict run id, 5-second limit on the start
  write, failure scope in the script). Owner then merged PR 76.
- Planned #52 and got approval with the recommended answers: samples left out with a
  switch, reviewers see content and reports, UTC day windows, commerce as "not
  connected yet", no caching. Built it with no migration; tiles link to the lists behind
  them; every number is tested against a direct SQL count on the Neon test branch.

## 2026-12-16 (issue #17, prompt reporting system)

- Planned #17 with the owner and got approval with these rules: buyers with an
  active entitlement can also report owner-archived paid prompts; every report
  requires written details (10 to 2,000 characters); rate limits are 10 reports
  per rolling 24-hour window anchored to the user's first report (no timezone
  dependency) and 2 reports for the same prompt in 24 hours; users do not see
  report details or history, only an open-report status on the prompt page.
- Built on branch `prompt-reporting`: migration `20261217030000_report_rules`
  (`report_guard` and `report_prompt_immutable`), `addToAnchoredWindow` in
  `lib/server/rate-limit.ts`, `lib/reports/validation.ts`,
  `lib/reports/eligibility.ts`, `lib/server/reports.ts`, `POST /api/me/reports`,
  real `ReportListing` component gated on `detail.viewer.canReport`, and cleanup
  of legacy browser-local demo reports in `DemoProvider` / `demo-storage.ts`.
  Staff moderation queue and resolution remain in #53.
- Addressed all six CodeRabbit findings on PR #77 and merged `origin/main` (#51):
  renamed migration to `20261217030000_report_rules` (past #51's `20261216070000`),
  excluded banned creators from `canReportPrompt` (preserving buyer read access),
  aligned JS validation and form counter to Unicode code points (`char_length`),
  checked for an open report before quota rejections (409 without burning quota),
  used canonical `listing.id` in the per-prompt counter key, validated `revisionId`
  against the currently displayed revision (412 on stale), and hid reports in
  `prompy_admin` when a staff member views their own prompt.

## 2026-12-17 (PR 77 reconciled with the admin reports queue)

- PR 77 (issue #17, from a contributor) also carried its own staff reports queue and
  migration `20261217010000_admin_reports`, which duplicates the queue built for #53
  (PR 79, migration `20261217010000_admin_reports_queue`, already applied to production).
  With the owner's decision that the owner's PRs take priority, PR 77 was trimmed to the
  member-facing reporting: the duplicate admin pages, permission, nav entry, migration and
  tests were removed, the report rules migration was renamed `20261217030000_report_rules`
  so it sorts after the migrations already on production, and the small privacy fix that
  hides reports from staff viewing their own prompt was kept. #17's moderation queue and
  resolution workflow are provided by PR 79 (#53).

## 2026-12-17 (issue #53, reports moderation queue)

- Planned #53 and #54 together and got approval with the recommended answers for both:
  build before #17 and #18 land (against test fixtures), resolve with links to the
  existing takedown and member pages, admin-only bulk dismiss, reporter handle only.
- Built #53 first with the migration `20261217010000_admin_reports_queue` (three views,
  two functions). Tested on the Neon test branch; not applied to production yet.
- With the owner'"'"'s approval the #53 migration `20261217010000_admin_reports_queue` was applied to
  production on 2026-12-17 after the backup branch `backup-before-admin-reports-queue-2026-12-17`
  (the owner chose to delete the older `backup-before-prompt-directory-fixes-2026-12-16` branch to
  stay under Neon'"'"'s 10-branch limit). Checked: both functions are SECURITY DEFINER with a pinned
  search path and runnable by the admin role but not PUBLIC; the helper is runnable by nobody
  but the owner; the three views are select-only for the role; the role has no access to the
  `report` table; it still writes only the eight `admin_*` login tables. `report` holds no rows
  yet (reports arrive with #17). The drift check showed only the unrelated payment-gateway
  index and default.
- CodeRabbit review of PR 79 (six comments, all valid) was fixed: the report page now shows model
  variant text, the bulk-dismiss notice says whether all, some or none were dismissed, the report
  tests read every page of the queue, `architecture.md` lists the migrations, and two database
  fixes went into a new migration `20261217040000_admin_reports_queue_fixes` (bulk dismiss skips
  the acting admin's own prompts; possible copies list each prompt once). That migration is on the
  test branch only at that point.
- With the owner's approval the #53 fixes migration `20261217040000_admin_reports_queue_fixes` was
  applied to production on 2026-12-17 after the backup branch
  `backup-before-reports-queue-fixes-2026-12-17` (the owner chose to delete the older
  `backup-before-admin-hubs-tags-2026-12-16` branch to stay under Neon's 10-branch limit).
  Checked: the bulk-dismiss function is still SECURITY DEFINER with a pinned search path, runnable
  by the admin role and not PUBLIC, and now skips the actor's own prompts; the copies view is
  select-only for the role, keeps its security barrier and returns one row per prompt; the role
  still has no access to `report` and writes only the eight `admin_*` login tables. The drift
  check showed only the unrelated payment-gateway changes.
## 2026-12-17 (issue #54, test records for Reviewed and Tested labels)

- Built #54 after #53 with the approved plan: records on the prompt and review pages,
  append-only, one audited function, label views. Added the correction rule (a newer fail
  for the same model takes "Tested" back) because records are never edited. The app
  shows the labels with #18. Migration `20261217020000_admin_test_records` is on the test
  branch only.
- With the owner'"'"'s approval the #54 migration `20261217020000_admin_test_records` was applied to
  production on 2026-12-17 after the backup branch `backup-before-admin-test-records-2026-12-17`
  (the owner chose to delete the older `backup-before-admin-user-actions-fixes-2026-12-16` branch
  to stay under Neon'"'"'s 10-branch limit). Checked: `prompy_admin_record_test` is SECURITY DEFINER
  with a pinned search path and runnable by the admin role but not PUBLIC; the two views are
  select-only for the role; the role has no access to `revision_test`; the append-only trigger is
  enabled; the two CHECKs exist (not validated against old rows, by design; the table holds no
  rows yet); the role still writes only the eight `admin_*` login tables. The drift check showed
  only the unrelated payment-gateway changes.
- CodeRabbit review of PR 80 (three comments) was checked against the code and fixed: a version
  keeps its id when withdrawn, edited and submitted again, so a test record could mark changed
  text as Tested. New migration `20261217050000_admin_test_records_bound` binds each record to the submission it was made for, makes the record form
  carry the submission time and refuses a stale one, counts only current records in the labels,
  and merges a double submit into the newest identical record. The form button now disables
  itself while sending. `main` was merged into the branch (PR 79's files), keeping both sides.
- With the owner's approval `20261217050000_admin_test_records_bound` was applied to production on
  2026-12-18 after the backup branch `backup-before-test-records-bound-2026-12-18` (the owner chose
  to delete the older `test-paid-prompt-access` branch to stay under Neon's 10-branch limit).
  Checked: the new `prompy_admin_record_test` (with the submission time) is SECURITY DEFINER with a
  pinned search path, runnable by the admin role and not PUBLIC, and the old signature is gone;
  both views are select-only; the role still has no access to `revision_test`; the append-only
  trigger is enabled; the role writes only the eight `admin_*` login tables. The drift check
  showed only the unrelated payment-gateway changes.
- Issue #55 (orders, entitlements and purchase history) was planned, approved and built on branch
  `admin-orders`: a new Orders section (list with status tabs that add up to all, filters by buyer,
  prompt, provider order id and date; order page with payments, refunds, access and the webhook
  events that mention the order), an admin-only revoke page with step-up, purchase history on the
  user page, sales on the prompt page and real numbers on the overview tile. Migration
  `20261217060000_admin_orders` was applied to production on 2026-12-18 (see below). It builds only on columns already on `main`, so it works with or without the open
  payment gateway PR (75).
- With the owner's approval `20261217060000_admin_orders` was applied to production on 2026-12-18
  after the backup branch `backup-before-admin-orders-2026-12-18` (the owner chose to delete the
  older `backup-before-admin-search-ops-2026-12-16` branch to stay under Neon's 10-branch limit).
  Checked: `prompy_admin_revoke_entitlement` is SECURITY DEFINER with a pinned search path,
  runnable by the admin role and not PUBLIC; `admin_order_overview` and `admin_order_webhooks`
  keep their security barrier and are select-only for the role; the role has no access to
  `purchase_order`, `payment`, `refund`, `entitlement` or `payment_webhook_event` and writes only
  the eight `admin_*` login tables. The drift check showed only the unrelated payment-gateway
  changes.
- CodeRabbit review of PR 81 (two comments, both valid) was fixed: the overview's paid tile now
  links to the paid list with a `paidFrom` filter that uses the same `paid_at` boundary, and the
  Orders date filters drop year 0 (PostgreSQL has no year zero, so the page would have thrown). No
  database change.
- Issue #57 (security signals and staff sign-in monitoring) was planned and approved with one
  change from the owner: admins sign out reviewers, only the superadmin signs out admins (and the
  owner described the wider hierarchy: admins control users and reviewers, the superadmin controls
  admins; role and permission changes by admins are a later, separate change). Built on branch
  `admin-security`: a Security page, the revoke hierarchy, signals computed from real rows, a
  lockout email alert, and the 180-day purge of sign-in records wired into the daily job.
  Migration `20261218010000_admin_security` was applied to production on 2026-12-19 (see below).
- With the owner's approval `20261218010000_admin_security` was applied to production on 2026-12-19
  after the backup branch `backup-before-admin-security-2026-12-19` (the owner chose to delete the
  older `backup-before-admin-prompt-directory-2026-12-16` branch to stay under Neon's 10-branch
  limit). Checked: `prompy_admin_signin_attention` and the replaced
  `prompy_admin_revoke_staff_sessions` are SECURITY DEFINER with a pinned search path, runnable by
  the admin role and not PUBLIC, and the revoke function now holds the admin-versus-superadmin
  rule; the owner-only purge function is not runnable by the role or PUBLIC; the three new views
  keep their security barrier, are select-only, and have no token, entry data, password or
  identifier hash column; the role still writes only the eight `admin_*` login tables. The drift
  check showed only the unrelated payment-gateway changes.

## 2026-12-16 (issue #13, responsive design, accessibility & UI polish)

- Planned and implemented Issue #13 in `prompy/`:
  - Hero (`TerrainContour`): removed top/bottom bars, "Pulse the map", and "A map of possibilities" card; styled with large editorial typography (`76px`/`86px`), light frosted glass (`50%` / `6px` blur), orbital hairline accent, elevated eyebrow pill, quick-topic pills (`Study`, `Coding`, `Productivity`, `Creative`) linking to real hubs/searches, `"See how it works"` anchor to `#how-it-works`, and `prefers-reduced-motion` static canvas handling.
  - Footer (`SiteFooter` & `app/page.tsx`): removed `.closing-section` above the footer, cleaned stale `"prototype"` copy, and added a full-bleed unrounded `75svh` dark-ink signature banner below the footer containing only the oversized `prompy.` wordmark.
  - Navigation & accessibility (`layout.tsx`, `SiteHeader`): added a keyboard skip link (`#main-content`), `aria-current="page"`, `Escape`-to-close mobile drawer with focus return, arrow/Home/End menu navigation, and mobile/tablet access to "Share a prompt" and "Sign in".
  - Discovery & UI primitives (`DesignerSelect`, `ConfirmDialog`, `HubScroller`, `MobileFilterShell`): replaced all native `<select>` dropdowns and `window.confirm` dialogs, hid OS hub scrollbars behind edge fades and scroll buttons, and collapsed mobile browse filters behind a toggle.
  - Prompt detail (`PromptDetailView`, `DetailPanels`, `ReportListing`): swapped "At a glance" to the left and "What to know" to the right, added accessible mobile `Prompt | Example output` tabs below `760px`, and moved reporting into a compact non-blocking anchored popover next to the trigger button.
  - Loaders, skeletons & curvature: added `EngravedLoader` (`prompy.` SVG with `useId` clip paths and reduced-motion static fallback) on focused routes, added warm layout-matching `loading.tsx` skeletons across routes, updated stale dashboard empty states to `EmptyState`, and unified rounded border-radius tokens.

- 2026-12-17: Rebuilt the landing hero (`TerrainContour`, `styles/hero.css`) to match the owner's design image: measured positions at 1672px, flat layout, halftone rings, orbit ornaments. Kept the animated dotted map. Header (72px, 'Sign in') was not changed and differs from the design's taller signed-in header.
- 2026-12-17: Added the hand-drawn "How Prompy Works" story under the hero; also fixed the contour canvas breakpoint to match the stylesheet at 1024px.
- 2026-12-17: Story made vertical with scroll-in drawing and a female character.
- 2026-12-17: Story polished with colour and richer animation.
- 2026-12-17: Story switched back to a horizontal three-panel strip.
- 2026-12-17: Restyled the story into site-style cards and section heading; muted the illustration palette.
- 2026-12-17: Story stacks vertically (down arrows) at 900px and below instead of swiping.
- 2026-12-17: Footer signature banner (`SiteFooter`, `styles/shell.css`, `styles/responsive.css`) simplified to `75svh` on desktop (scaling cleanly across tablet/mobile/landscape heights and using container-query sizing `22.5cqw` down to `320px`) showing only `prompy.` with unified `#1c251a` footer background and synchronized sheen/float/dot-pulse animation (with the `prompy` word and `.` dot split into sibling spans so `-webkit-background-clip: text` does not render a stray white dot on the left edge, and disabled cleanly under `prefers-reduced-motion`); `.footer-last` stays visible below `1100px` as a responsive CTA row/stack, mobile footer links meet touch comfort (`40px`), and dark-surface focus outlines use `#8fb2ff`.

- 2026-12-17: Prompt cards now preview the real text example output (paid cards too), card size unchanged; non-text outputs deliberately left for later.
- 2026-12-17: Detail page shows formatted example output and sample input (shared MarkdownView).
- 2026-12-17: Added copy buttons for sample input and example output.
- 2026-12-17: Consistency pass: creator Preview and website notes use MarkdownView; Copy output only on text examples.
- 2026-12-18: Fixed the valid CodeRabbit comments on PR #83 (no-JS fallbacks, loader label, draft-switch dialog and autosave, checklist and copy announcements, header ArrowUp, live reduced motion, hero height, table parsing, card preview kind and staff-takedown rule). `decisions.md` and `roadmap.md` updated.

## 2026-12-19: Wallet plan

- Owner changed the plan: a wallet that users top up and buy with; only sales earnings can be withdrawn; paid listings limited to eligible creators; payout details taken at first withdrawal; withdrawals paid by hand (no gateway split or payouts). Owner approved the plan (issue #92) and the PR 75 follow-up migration was applied to the main Neon branch.
- Started the wallet ledger (issue #85).
- Built wallet top-up (issue #86): a wallet page, top-up through the gateway, credit once, reversal on a lost dispute. Top-up limits ₹10 to ₹50,000.
- Owner asked for the admin website side of withdrawals: added issue #93 and admin sections on issues #86 to #90. Then asked for `context/` to be audited for both apps; wallet rules, product spec, admin plan and migration notes were added.
- A second CodeRabbit round on PR 75 was fixed (expired-order finality, checkout races, access from another order, cutover and rollback rules).
- With the owner's approval, the wallet ledger and top-up migrations were applied to the main Neon branch. Open pull requests: 75, 94 (ledger), 95 (top-up), to merge in that order.
- The owner saw no wallet screen before top-up existed; the wallet page is on the `wallet-topup` branch and buying from it comes with issue #87.
- Owner merged PRs 75 and 94 and said to continue. Built buying with the wallet (issue #87).
- Issue #58 (security review and launch checklist) was planned and approved, with one addition from
  the owner: the admin site gave no sign that a click did anything, so loading screens and pressed
  button feedback were added (a loading screen inside the page frame, a spinner on sidebar links,
  submit buttons that disable and spin, filters that stay on the page). Built on branch
  `admin-launch-review` from `main`: the review as tests, a header-check script, the runbooks and the
  checklist. No migration. The live domain does not exist yet, so the header check on it and the
  owner items stay open in the checklist.
- CodeRabbit's review of PR 84 (#57) was checked and its seven comments fixed on branch
  `admin-security-fixes`: the Security page text, the alert cooldown and its concurrency, banned
  admins as alert recipients, the address-cluster cutoff, the overview burst tile and the revoke
  function's target role. The last one is a new migration `20261219010000_admin_security_fixes`,
  applied to production on 2026-12-19 (see below).
- With the owner's approval `20261219010000_admin_security_fixes` was applied to production on
  2026-12-19 after the backup branch `backup-before-admin-security-fixes-2026-12-19` (the owner
  chose to delete `backup-before-admin-reports-queue-2026-12-17` to stay under Neon's 10-branch
  limit). Checked: `prompy_admin_revoke_staff_sessions` is still SECURITY DEFINER with a pinned
  search path, runnable by the admin role and not PUBLIC, and now requires a current reviewer or
  admin role; the role still runs the same 35 definer functions and writes only the eight `admin_*`
  login tables. The drift check shows only the `wallet_topup` table from another branch's migration,
  which this branch does not contain.
- CodeRabbit reviewed PR 95; fixed closed-order rechecks, provider re-confirmation, lock key spelling, second-capture flagging, the wallet limit, test env loading and the cutover rule.
- Design change from the owner: every admin is also a reviewer, and admins (and, as recommended, the
  superadmin) may review their own prompts while a reviewer may not; reports about their own prompts
  must also be visible to admins and the superadmin. Built on branch `admin-reviewer-self-review`:
  migration `20261219020000_admin_self_review` (applied to production 2026-12-19, see below), role
  helper `mayActOnOwn`, pages and messages made role-aware, the `ownPrompt` audit mark and badge,
  role labels. Owner's answers to the plan questions: proceed with the recommended answers.
- With the owner's approval `20261219020000_admin_self_review` was applied to production on
  2026-12-19 after the backup branch `backup-before-admin-self-review-2026-12-19` (the owner chose to
  delete `backup-before-test-records-bound-2026-12-18` to stay under Neon's 10-branch limit). Checked:
  the helper and the replaced functions keep their pinned search path and grants (the admin role runs
  the same 35 definer functions, PUBLIC runs none of the new ones), the append-only trigger and the new
  `audit_log_mark_own` trigger are both enabled on `audit_log`, and the role still writes only the
  eight `admin_*` login tables. The drift check shows only the `wallet_topup` table from another
  branch's migration, which this branch does not contain.
- CodeRabbit's one comment on PR 112 (bulk dismiss left no `ownPrompt` mark) was fixed with the new
  migration `20261219030000_admin_self_review_fixes`, applied to production on 2026-12-19 (see below). The merge conflict with `main` was in `context/` only (both sides kept).
- With the owner's approval `20261219030000_admin_self_review_fixes` was applied to production on
  2026-12-19 after the backup branch `backup-before-admin-self-review-fixes-2026-12-19` (the owner chose
  to delete `backup-before-report-rules-2026-12-17` to stay under Neon's 10-branch limit). Checked:
  the bulk dismiss function keeps its pinned search path and grants (the admin role runs it, PUBLIC does
  not), now contains the `ownPrompt` mark, the role still runs the same 35 definer functions and writes
  only the eight `admin_*` login tables. The drift check shows only the `wallet_topup` table from
  another branch's migration.
- CodeRabbit reviewed PR 109; fixed the lost-response message, how top-up reservations are released, dispute attribution for top-ups and the payments section of the architecture notes.
- Owner merged PRs 95 and 109 and asked for the next step: built the paid-listing limit (issue #88).
- CodeRabbit reviewed PR 113; a paid prompt keeps its exemption across editor tabs and when an update goes free and back to paid.
- Owner merged PR 113 and asked for the next step: built encrypted payout details (issue #89).
- Owner approved the payout migration on production and asked for issues to be batched per pull request: withdrawals and admin screens (#90, #93) joined PR 114, with CodeRabbit fixes.
- Owner asked that admins not be restricted on their own withdrawal requests.
- Owner asked for a loading state while a profile photo uploads and a check of avatar upload on
  production. Built the loading state in Settings. The Cloudinary key was refused with 403 (missing
  `create` permission); the owner fixed its role the same day. Checked after that: a real upload,
  display, reload and removal work on a local build with a Neon test branch, and production recorded
  a successful photo upload (later removed by its owner).
- Fixed the second CodeRabbit review of PR 114 (dispute warning, ban and top-up flags, queue paging, kept input across the emailed code).
- Owner approved the next plan: built the missed-payment check and the admin webhook log (issue #56).

## 2026-12-19 (issue #96, first-party analytics)

- Owner asked for first-party analytics kept in Prompy's own database and shown on the admin website,
  with GitHub issues first. The audit found no tracking of any kind, and that the overview counts a
  sandbox order as revenue (#97). Plan and sub-issues #97 to #108 were created and the owner approved them.
- Owner confirmed that the dashboard goes in `prompy_admin/`. A separate `admin-context/` folder was
  asked for and then dropped: admin notes stay here.
- Built the first page (issue #98) from existing records. It needed one small view for stars per day,
  applied to the Neon test branch `admin-database-role` only. Bars on the overview, Security and Search
  index pages moved from inline styles to SVG. Tests that read source files now also run on Windows.
- Owner asked to do two or more issues at a time because review limits make each round slow, so #97, #99
  and #100 were added to PR #115. Orders and top-ups now say whether they are tests; the event catalog,
  its tables and the collection endpoint exist but stay off. With the owner's approval all three
  migrations were applied to production on 2026-12-19, after deleting the backup branch
  `backup-before-admin-test-records-2026-12-17` (Neon's 10-branch limit) and making
  `backup-before-analytics-2026-12-19`. Checked: drift is empty, the admin role reads the five views and
  none of the `analytics_*` tables, all three orders and the one top-up are marked `sandbox`, no events.
- Found while building #97: wallet balances from sandbox top-ups would still be spendable after payments
  go live, so they have to be cleared first (see `architecture.md`).
- Owner asked again for several issues at a time, so #101, #102 and #103 were added to PR #115 (still open
  and not reviewed by CodeRabbit). The browser and server events and the daily job are built and checked in
  a real browser against the Neon test branch; collection stays off. One more small migration,
  `20261220010000_analytics_first_week_copy`, waits for the owner's approval on production.
- 2026-12-20: merged `main` (payment check) into PR #115 and fixed CodeRabbit's review: old unbuilt days are
  retried, salts go the next night, formatted phone numbers are refused, missing pages count as `other`, and the
  database tests no longer touch rows they did not make.
- Owner approved ("yes") and `20261220010000_analytics_first_week_copy` was applied to production, with
  `backup-before-analytics-2026-12-19` as the backup. Drift is empty. Collection is still off.

## 2026-12-19 (issue #10, production record)

- Recording what the PR 36 merge missed. On 2026-12-14, with the owner's OK, a
  Neon backup branch was taken, then `20261214020000_search_review_fixes` and
  `20261214030000_star_rules` were applied to production (drift empty) and the
  10 production samples were moved to the Prompy Samples profile.
- Fixed the CodeRabbit review of PR 118 (queue rotation, time limit, refusals, dispute links); issue #56 stays open for the rest.
- PR #115 was merged and deployed. The admin dev server now hides the Next.js dev badge, whose styles the
  content security policy blocks, so its help text showed on the page.
- 2026-12-20: owner said to do issues #108, #105 and #106 together in one pull request. Switching collection on still
  waits for legal advice, approval of the `/privacy` text and a contact address.
- 2026-12-20: owner approved applying `20261221000000_admin_analytics_today` to production; applied, drift empty.
- 2026-12-20: fixed the CodeRabbit review of PR #120 (today's counts, retention period, conversion labels, retention
  wording on `/privacy`, deletion runbook).

## 2026-12-20 (issue #121, dark mode)

- Owner asked for a light and a dark mode for the whole Prompy website, with the toggle shared by every
  component and nothing camouflaged, planned and built in one go, with an issue and one PR for it.
- Palette decided ("night field", see `decisions.md`), plan written into issue #121, built in one PR: colour
  tokens in `styles/theme.css`, one `ThemeProvider`, header toggle, theme-aware landing map, contrast tests.
- Fixed in passing: the footer's "Start exploring" button had dark text on the dark footer; it is now a light pill.
- Light mode looks the same: a few near-identical shades were merged into one token each, and the count on an active library tab is now lighter so it stays readable.

## 2026-12-20 (prompt card images)

- 2026-12-20: owner asked for five Pinterest images to replace the prompt card images, allotted randomly. Owner then clarified that the card should show the prompt's output and the five images are demo outputs for now, so the card uses a real example output image when there is one and the demo output otherwise (PR #122).
- 2026-12-20: owner asked for the hub images to be replaced with images that match each hub's topic, found on the internet. Done with free Unsplash photos stored in the repo, a data migration for the existing hubs (needs the owner's OK to apply to production), and the admin picture list updated.

## 2026-12-20 (issue #13, merging main into the branch)

- Owner asked for `main` (70 new commits: wallet and Cashfree payments, analytics, admin orders, withdrawals and security pages, dark mode, card and hub images) to be merged into `issue-13-responsive-accessibility`. Decisions: keep main's output images on cards and leave the #13 text preview for later; keep both the #13 header changes and main's theme toggle; keep the #13 `TerrainContour` and re-apply main's changes; move #13 colours to `theme.css` tokens; add loading screens for the routes main added. Context files merged in date order.
- 2026-12-20: merge done. Dropped the card text preview but kept `MarkdownView` and its parser (the detail page uses them); its styles moved from `card-output.css` to `styles/markdown.css`. The footer keeps the #13 signature banner plus main's Privacy link. Every colour from the hero, story, banner, loader and new controls now comes from `theme.css` tokens (light and dark), including new `--hero-field`, `--banner-*` and `--st-*` tokens. Added loading screens for `/wallet`, `/wallet/topup/[id]`, `/checkout/order/[id]`, `/me`, `/practice/[slug]` and `/privacy`. Typecheck, unit tests (343) and build pass; database tests were not run. Not yet done: a mobile and keyboard pass over main's new wallet, payout, withdraw and privacy screens.
- 2026-12-20: dark-mode fix for the "How Prompy Works" story (grey blobs and bright desk replaced with dark-theme tokens `--st-blob`, `--st-desk-front`, `--st-wood`, `--st-metal`, `--st-mint`). Responsiveness audit: public pages (home, sign-in, register, forgot password, privacy, not-found) checked at 320, 375, 768, 1024 and 1440px with no horizontal overflow. Fixed links and buttons under 24px tall (footer, card hub and tag links, hero link; 44px on touch screens) and gave the wallet, top-up and payment screens a width-safe layout. Signed-in pages (explore, prompt detail, create, dashboard, wallet) could not be opened without an account, so they were reviewed in code only; the local database also lacks main's newer migrations, so some data pages show fallback content.
- 2026-12-20: fixed CodeRabbit's second review of PR #83 (13 comments). Draft editor: the open draft's own link skips the leave guard so autosave is never left paused. `DesignerSelect`: the closed button is named by its label and current choice; a real native select carries the field until the page is interactive (also for the controlled model select) so exactly one control submits; an unknown value (for example `?language=zz`) shows and submits the first option. Header drawer only collapses once the page is interactive, so the menu works without JavaScript. Also: example "Copy output" is tracked, the still hero canvas repaints on a theme change, the footer button keeps its hover text, the story blob animation stops under reduced motion, 44px touch targets for the new controls, a linear-time table parser, and PR references corrected to #83.

## 2026-12-21 (curation reviewer screen)

- 2026-12-21: after the research on open-licence prompt sources (prompts.chat and other CC0 or MIT collections; 21st.dev, Reddit and Instagram not collectable without permission), owner asked to build the reviewer screen now: Accept, Reject and "Needs a second glance" buttons at the bottom, decisions accumulating, a Publish button that sends the accepted prompts to the main site, edit tools (add or remove tags, change About and the other fields), and dropdowns wherever a choice can be made from a list. Built on branch `reviewer-curation` with a new migration (test branch only), the `/curation` pages, an import script and tests. Open: owner's OK to apply the migration to production, the first real import, and which official account publishes.
- 2026-12-21: the deployed admin site failed on /curation with "relation admin_curation_counts does not exist" because the code was deployed before its migration. Owner approved applying it. Backup branch `backup-before-admin-curation-2026-12-21` taken (owner chose to delete `backup-before-reports-queue-fixes-2026-12-17` to make room). Both curation migrations applied to production inside one transaction each and recorded with `migrate resolve`, because `migrate deploy` would also have applied the unapproved `20261222000000_hub_photos`. Drift check empty; the role reads the new views, runs only the three new functions, cannot read `curation_item` or `revision_tag`.

## 2026-12-21 (trending page, issue #127)

- 2026-12-21: owner asked for a design for a very memorable trending page, then for how to judge a good prompt from the analytics we store, a simple but accurate score, whether to store ranks, and a Hot section. Decisions are in `decisions.md`. Built on branch `trending-page`: `/trending` (period tabs, hub chips, poster blocks for the top four, chart rows with movement arrows and 14-day pulse lines, paging, Hot right now), the `trending_rank` table and migration, the nightly job, heat colour tokens, and tests. Typecheck, unit tests (361 in the app, 545 on the admin site) and build pass. The migration and `tests/integration/trending.test.ts` were not run: no database was configured in this session. Open: run the migration and database tests on a Neon test branch, the owner's OK to apply it to production, and tuning the gate numbers once real analytics exist.
- 2026-12-21: owner asked for the migrations to be applied to the main Neon database. Only `20261224000000_trending_rank` was pending. Neon refused new branches (limit), so it was checked with a dry run that rolled back, then applied to `production` and recorded in `_prisma_migrations`; the table is empty until the 02:30 UTC job first runs. Owner standing instructions: never put Claude's name in commits or pushes, commit and push only as the owner's own GitHub account, and do not commit or push unless asked.
- 2026-12-21: owner then asked for a calmer, more professional page with less detail and attractive wording, and later for the richer rows back (rank pill, hub, Free tag, pulse line) with more polish. Done: sharper copy ("Climbing fast", "Catching fire"), a poster layout fix (the movement badge no longer takes its own grid cell) and a chart-row grid fix. Owner also removed the 3-star gate on Hot (now 1 star in 48 hours) and switched off the viewer-days gate on the chart (`MIN_VIEWER_DAYS` is 0; the score gate of 3 stays). Unused `--chroma-*` colour tokens left by an abandoned colour experiment were removed from `theme.css`.
- 2026-12-21: owner asked to test on the production database. The committed database test was not run there (it saves rows and fires star triggers); instead the scoring, Hot and rebuild logic were run as SQL inside transactions forced to roll back, and a follow-up query found no leftover rows. The real TypeScript job and `npm run db:drift` have still not been run.
- 2026-12-21: PR 130 review (Copilot and CodeRabbit) fixed: the rebuild's advisory lock now uses `$executeRaw` (the driver cannot read the void result of `$queryRaw`, which would have aborted every nightly build), per-period transaction limit cut to 20 s to fit the 60 s route limit, copier window counts whole days like the star window, Hot checks cards before taking six, an out-of-range `?page=` redirects to the last page, star buttons refresh so a prompt shown twice stays in sync, rank numbers use contrast-safe colours, the poster numeral no longer blocks clicks, the hero glow is clipped on narrow phones, and stale comments and docs were corrected. Left as known limits: analytics keeps only the top 500 prompts per day (a prompt below it loses copies in the score), and a prompt that drops out of the chart and returns on a same-day rerun shows NEW.


## 2026-12-21: Issue #132, member-site branding

- Owner approved implementing #132 on an isolated branch and asked to review
  before any commit. Submission-rule changes were explicitly dropped.
- Added the supplied toucan to the header, footer, full loader and browser/app
  icons, with locally served resized assets and a shared component.
- Homepage and footer use "Stop Guessing. Start Prompting." Loading screens
  and skeletons use "Every Token Counts—Start with a Proven Prompt."
- Shared identity lives in `prompy/lib/brand.ts`. Existing route skeletons,
  loading labels, reduced-motion behavior and theme tokens are retained.
- Work is isolated in a worktree; the existing checkout and its uncommitted
  dependency changes are preserved. No admin, draft/submission, database or
  deployment change. Owner reviewed the preview and approved the local commit;
  push and PR remain pending.
- Validation in the isolated worktree on Node 24: typecheck passed, all 363
  unit tests passed, production build passed, and `git diff --check` passed.
  Browser checks covered the light/dark homepage, phone-width headline,
  loaded logo assets, footer, icon metadata, and the loading message during
  the initial page load. The preview runs on port 3001 for owner review.

## 2026-12-22 - Fill placeholders on every prompt

- The owner noticed a real curated prompt with `{article_word_budget}` had no
  "Fill placeholders" button. Cause: the button was limited to seeded samples
  and `/practice/[slug]` read the static demo catalog, so it 404'd for database
  prompts.
- Fix on branch `practice-all-free-prompts` (cut from `main`, own worktree):
  the practice page loads the prompt with `getPromptDetail` (access decided
  before any text is read), supports model versions, and the button appears
  when the viewer can read the text and it has placeholders. No schema,
  admin or deploy change. An audit found and fixed one bug: a placeholder named
  like an Object member (`{constructor}`) crashed the fill step, so
  `fillPlaceholders` reads own keys only. Typecheck, 365 unit tests and the
  build pass.
- CodeRabbit review (PR #134), both fixed: copies on the practice page now
  record `prompt_copied` (or the owner's library copy) through the same
  `copyTarget` rule as the prompt page, which moved to
  `lib/prompt-detail/copy-target.ts`, never sending typed values; and
  "Copied" shows only while the preview still equals the text that was copied.

## 2026-12-22: SEO audit and plan, then the build (issue #19, branch `seo`)

- Audit of prompy.tech: every page `noindex`, everything except the landing page behind
  sign-in, no robots, sitemap, canonicals, social tags or structured data, generic
  titles. PR #125 only fixed the basics for `/` and `/privacy`; it is 21 commits behind
  `main` and conflicts, so the SEO work was rebuilt from `main` on branch `seo`.
- Owner's decisions: pages open to guests; free prompts show the first half only, cut on
  the server (not blurred in the browser); the full prompt needs sign-up or sign-in.
  Goal: rank for prompt hub, skills hub, prompt storage, marketplace and "how do I do
  X with AI" searches. Honest note given: first place cannot be promised.
- Built: public page list, server-side half prompt, per-page metadata, robots, sitemap,
  JSON-LD, `llms.txt`, landing FAQ, keyword-only guest search. Verified on a local
  production build against the Neon test branch: the hidden half is absent from the
  HTML and the page data, `/api` answers 401 to a guest, paid prompts stay locked.
- Not code (owner): Search Console and Bing verification, backlinks, content growth.


## 2026-12-22 - Issue #136, admin review formatting

- Owner wanted admins to review prompts and examples as users see them (text,
  Markdown, code, image, website) and to be able to tune per-user limits. One
  issue (#136), two parts; the formatting part goes first, limits second.
- Part 1 on branch `136-admin-review-formatting`: new `components/review/` and
  `lib/review/{markdown,output}.ts` in `prompy_admin/`. All 23 saved examples
  have no chosen output kind, so the kind is worked out as on the public page
  (needs the hub slug, read from `hub` by name; no migration). Only plain https
  links are shown and none are fetched from the admin session.
- Part 2 (platform settings) built on the same branch at the owner's request
  (admins as well as the superadmin may change them): migration
  `20261224010000_platform_settings` (table, two admin views, function
  `prompy_admin_setting_set`), `lib/settings/definitions.ts` and
  `lib/server/settings.ts` (60-second cache, falls back to defaults) in the
  member app, Settings page in `prompy_admin/`. Neon refused a test branch
  (branch limit), so the migration was tested on a local Postgres 18 with
  pgvector (all migrations, drift empty, role grants, function refusals).
  Applied to production on the owner's approval (`prisma migrate deploy`).
- PR #139 review (Copilot, CodeRabbit) fixed: the setting version token is now
  strictly increasing (new migration `20261224020000_platform_settings_fixes`,
  tested locally, **not yet applied to production**); the paid-threshold
  environment variables are retired (they made the Settings page and the app
  disagree); the admin user page uses the live thresholds; settings are read
  before a transaction opens; Markdown and code fences close only on a fence
  as long as the opening one (both parser copies); paid submissions show the
  buyer-facing teaser apart from the staff-only full text; linked output
  addresses show for every output kind; the misleading change count was removed.

## 2026-12-22 - Header avatar and username (issue #137)

- Cloned the repository and created issue #137 for the header's generic Account
  label and session-name initial. The requested reference is the dashboard's
  saved profile avatar and @username.
- Implementation uses the existing authenticated profile API and refreshes the
  header after profile saves and avatar choices, uploads and resets. Account
  changes and sign-out discard the previous identity; slow requests cannot
  overwrite a newer refresh. The existing menu and its keyboard behavior stay.
- The user requested a PR and explicitly asked to verify the result and receive
  checking instructions before any merge. Keep the PR unmerged until approval.
- Validation on Node 24: all 407 unit tests and the production build passed.
  Fourteen local browser checks covered real header/settings/avatar components
  with mocked session/profile responses, both themes, keyboard menu controls,
  avatar changes, account switches, failed/late responses and 13 widths from
  320px to 1440px. No production data was used; live Cloudinary delivery still
  needs user verification. The temporary browser fixture was removed.
- PR [#138](https://github.com/Vichanshu/prompy/pull/138) was opened under
  `crazxy2307` and held unmerged for user verification. Typecheck also passed.
- The user explicitly approved merging on 2026-12-22. Review fixes reset
  failed-avatar state when the selected image changes, reject callbacks from
  previous accounts before they can abort current work, clear identity after a
  current failed read, and match the response server-session user ID before
  displaying it. The background-loading fallback description was clarified.
  All review findings were addressed; none were skipped. Eighteen local browser
  checks passed, including the four added regression cases.
- After the review fixes, typecheck, all 407 unit tests, the production build
  and `git diff --check` passed again on Node 24. No database migration or
  production data access was needed.

## 2026-12-23 — Real output screenshots and examples (#140)

- User reported generic thumbnails and missing examples on eight imported prompts and approved a creator-editor change. After briefly considering generating fresh outputs, the user chose whichever method uses fewer tokens; use Ukiverse’s public, matching output images and demo videos with attribution. No Ukiverse sign-in is needed for these public previews. Do not claim independently generated or tested outputs.
- Added output format, public image URL and output/demo URL to saved examples, server URL validation, round-trip support, older-client media preservation and shared preview rendering. Existing example columns and normal submission/Admin review are reused; no migration or admin app changes.
- Keep the PR unmerged until the user verifies the result and approves merging. Update the eight existing listings after deployment. Unit/type/build and local component browser checks are recorded in the PR; database integration and drift checks cannot complete in this checkout without a configured test database.

- PR #141 review follow-up (2026-12-23): example saves carry a revision-scoped example identity so repeated clearing never deletes a secondary row. Legacy omitted-media validation uses the effective stored output inside the save transaction. Editor code previews strip fences like public pages; discovery and trending images use quoted, escaped CSS URLs. User approved merging without the remaining database checks.

- 2026-12-24: While applying the approved output-media imports, longer update saves repeatedly returned a server error. Apply the existing 20-second creation transaction budget to complete update saves as well; retain owner locking and atomic writes. No migration. Verify by retrying the existing revisions through the normal creator and Admin workflow.

## 2026-12-26 — Request a hub (PR #145)

- Owner asked whether members can create hubs (only admins can) and then for a "request a hub" option in the hub picker of the creator editor, implemented, tested and shown with screenshots.
- Built on branch `hub-request` (worktree, from `origin/main`): table `hub_request` and migration `20261226000000_hub_requests` (applied to the Neon test branch only), member API and editor panel, admin queue and decision on the Hubs page. Tests: 431 app unit tests, 583 admin unit tests, 12 new database tests for filing and limits, 6 for the admin side; the admin-role grants test lists the new view and function.
- Found by testing in a browser: the first version of the panel was a form inside the editor's form, so Send reloaded the page; it is now a plain panel with a button, with a unit test against nested forms. Also fixed the Language field stretching beside the taller Hub field.
- Not done: migration not applied to production (needs the owner's approval and a backup branch), no email to the member when a request is decided (they see the outcome in the editor).
- PR #145 review (2026-12-26): CodeRabbit's 9 minor findings were all valid and fixed: "Add this hub" replaces typed text (new `HubNameField`), the waiting count is the true total, tests read fixtures by id, the panel is disabled while sending and counts characters as the validator does (no `maxLength`), the member's list shows every waiting request and the latest decided by decision time, hub names are compared tidied, a deleted handler no longer blocks, and the close button is 44px on touch screens. New migration `20261226010000_hub_requests_fixes` (test branch only).

## 2026-12-26: Issue #143, Collections refresh

- Owner assigned #143 and requested an isolated branch, localhost:3001 review
  and no commit before approval. Existing checkout changes are preserved.
- After the manual-membership plan, owner explicitly chose automatic
  membership within curated themes. Topic-tag rules match published revisions
  and normal discovery eligibility. New tags alone do not create themes.
- Six themes follow a read-only audit of published titles/tags: study, work,
  web development, content creation, financial research and careers. Original
  three collection URLs remain. Overview/home counts and previews come from
  live queries; detail results use shared cards, viewer stars and pagination.
- Empty themes retain their URLs but are omitted from discovery. Added a
  distinct error state. No migration, job, dependency or admin-site changes.
- Typecheck, all 427 unit tests, production build and two select-only
  database integration checks passed. No test data was created or edited.
  The preview moved from port 3001 to 3000 at the owner's request because
  authentication rejected the 3001 origin. The owner signed in, reviewed the
  result and approved the current design and local commit; further design
  changes are deferred to later PRs. Agent browser verification covered the
  public homepage's collection links/counts; authenticated visual review was
  performed by the owner. Branch pushed and PR #144 opened.
- PR #144 review follow-up: verified and fixed all three supplied CodeRabbit
  findings. A collection-query failure now falls back only for collections
  on the homepage; profile collection footers explicitly use the shared footer
  class; roadmap status links the open PR. No membership or access-rule change.
  Follow-up validation: typecheck, all 427 unit tests, production build and
  diff whitespace checks passed. Public-profile browser check confirmed flex
  layout, spacing and actions on all three collection footers. Preview restarted
  on localhost:3000; owner reviewed the fixes and authorized commit and push
  to the existing PR #144 branch.
