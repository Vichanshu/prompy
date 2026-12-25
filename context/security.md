# Security rules and review checklist

Use this as a checklist when planning and before opening a pull request. The
second half lists the bug classes CodeRabbit actually found in earlier PRs, so
new work can avoid them up front.

## Non-negotiable rules

- [ ] **Paid lock on the server.** Decide access before reading any prompt body
      (`lib/server/prompt-access.ts`, rules in `lib/prompt-detail/access.ts`);
      only that module and the owner's own draft and publishing code touch the
      body tables (a unit test enforces the list). For a locked prompt, do not query
      `prompt_revision_body` or `prompt_variant_body` at all. Locked text must not
      reach HTML, JSON, metadata, search indexes, exports, logs or caches. CSS
      blur covers filler lines, never real text.
- [ ] **Unlock only from verified state.** Free prompt, the owner, or an active
      entitlement created from a verified paid order. A browser redirect never
      grants access. A revoked entitlement locks again on the next read. The
      database lets an order become paid only with a captured payment for its
      exact amount, and a revoked entitlement never returns to active. Grants
      and revocations only through `lib/server/entitlements.ts`, called by the
      payment webhook; no route grants access. No refunds (owner decision).
- [ ] **Staff read prompt text only through the admin site's audited
      database function** (`prompy_admin_read_revision_body`, issue #41). No
      app-side admin bypass, no SELECT on body tables for the admin role.
- [ ] **Public preview is its own text.** The draft validator and submission
      refuse a paid prompt's preview that shares 60 characters in a row with
      the prompt.
- [ ] **Logs carry no content.** Log unexpected errors with `logServerError`
      (class, Prisma code, target, stack frame), never the error message, which
      can echo query arguments.
- [ ] **Owner-only private data.** Drafts and private prompts are read and written
      only after checking the session owner; a missing or someone else's record
      is a 404 (do not confirm it exists).
- [ ] **Own-data pages name no user in the URL.** The dashboard reads only the
      session user. Public profile pages never show owner controls or owner-only
      tabs to anyone else; a "preview as visitor" switch may only remove powers.
- [ ] **Never trust the client** for owner id, creator id, status, price,
      visibility or entitlement. Take the owner from the session.
- [ ] **Sign-in gate.** `proxy.ts` allows only the pages in
      `lib/auth/public-pages.ts` (deny by default: browsing, hubs, tags, creators,
      prompt pages, privacy, `/auth*`), Better Auth's `/api/auth/*`, static files and
      the avatar route. Prompy API routes return 401 and re-check the session themselves.
- [ ] **Guest preview is cut on the server.** A visitor without an account (or with an
      unverified email) gets at most the first half of a **free** prompt, through
      `readPromptPreview` in `lib/server/prompt-access.ts` only; the rest is never read
      into the page, page data, metadata, JSON-LD or sitemap. Never blur real text with
      CSS. Paid prompts give a guest no text at all. Structured data and metadata use
      public listing fields only.
- [ ] **API wrapper.** Write routes use `withAuth` (`lib/server/api.ts`): verified
      session, trusted origin, permission check, `private, no-store`.
- [ ] **Cards carry example output only, never the prompt.** Cards show an output image today (main's `output-image.ts`); the text preview from #13 is left out for now. If a text preview returns, it comes from the first saved text example (public by design, also for paid prompts), clipped on the server, and is rendered as elements from a markdown subset, never as HTML. The card select still never reads the revision body (a unit test checks it).
- [ ] **Public views exclude private data.** Public counts, tag lists, hub pages,
      profiles and search use only published public prompts.
- [ ] **Validate input on the server** with the same module the form uses
      (for example `lib/drafts/validation.ts`). Cap request body size. Refuse
      unknown keys. Render user content as text, never HTML.
- [ ] **Database is the last line.** Add CHECKs and triggers for invariants
      (prices, publish state, frozen revisions, https-only links, immutable slugs).
- [ ] **Uploads.** Check type by magic bytes, cap size, sign uploads on the
      server, never accept SVG uploads, serve generated SVG only through `<img>`
      with a strict CSP and `nosniff`.
- [ ] **Rate limits and abuse controls** for creation, reports, stars, checkout,
      search and auth. Stars: 60 changes a minute per person.
- [ ] **Stars.** Only publicly listed prompts (API check plus `star_guard`
      trigger); one per person (primary key); counts only from triggers; the
      same 404 for unknown, invalid and non-public ids; unstar answers the same
      whether a star existed; only counts are public, never who starred;
      banned creators' prompts unlisted everywhere.
- [ ] **Prompt reports** (issue #17). Signed-in, verified users only (`withAuth`,
      trusted origin, chunked 16 KB JSON cap, strict unknown-key refusal). Only
      publicly listed prompts or owner-archived paid prompts of non-banned creators
      for which the caller holds an active entitlement (API check via
      `decidePromptAccess` + `canReportPrompt` plus `report_guard` trigger);
      self-reporting refused (403 + SQL); unknown, private, draft, staff-taken-down,
      hidden-sample and banned-creator prompts all return the same 404.
      `reporter_id` comes from the session; `revision_id` is sent from the viewed
      page and checked against `access.revisionId` (412 if a newer approved version
      went live); details required (10–2,000 Unicode code points matching SQL
      `char_length`) and never logged. One open report per `(reporter_id, prompt_id)`
      checked before quota rejections (`409`, consumes no quota, `report_one_open_idx`
      as final concurrency guard), plus rolling 24-hour limits anchored to the first
      report (10 per user, 2 per canonical `listing.id`) committed atomically with
      the insert. Reporter identity and report details are never exposed to creators
      (including staff viewing their own prompt in `prompy_admin`) or other users.
- [ ] **Search.** Index only published public text (`prompy_search_refresh`);
      per-user search limits (120 a minute, 30 meaning-based); a daily embedding
      budget; the cron routes `/api/internal/search-index`, `GET
      /api/internal/payment-check`, `GET /api/internal/analytics-daily` and `GET /api/internal/trending` are the only sign-in exceptions
      besides webhooks, and answer 404 without `CRON_SECRET` (GET) or, for search, the
      separate `SEARCH_ADMIN_SECRET` (POST), constant-time
      compare, secrets under 32 characters rejected; admin search functions
      have EXECUTE revoked from PUBLIC and are granted to the admin role only;
      every SECURITY DEFINER function sets `search_path = public, pg_temp`
      (pg_temp last, so temporary tables cannot shadow real ones);
      the indexer re-checks that a prompt is public and published before
      sending its text to the provider; no model or provider names in user responses;
      provider errors logged and stored without the token or response text.
- [ ] **Publishing.** Only a reviewer's approval publishes; the app has no
      route that publishes, approves, rejects or takes down. The database
      allows only the listed status and version moves (triggers), so a bug or
      a direct query cannot skip review. Review functions check the reviewer
      is an unbanned `admin` who does not own the prompt, lock the prompt then
      the version, and refuse stale decisions. Submissions: 20 a day and 10
      waiting per person by default (an admin can change both from the admin Settings page, within a fixed range). Internal review notes are never sent to the owner.
      Buyers with an active entitlement keep reading an owner-archived paid
      prompt, at its published (approved) version only, never an update.
- [ ] **Admin website.** Every response carries a per-request CSP nonce
      (no `unsafe-inline`; `unsafe-eval` only in development),
      `frame-ancestors 'none'`, HSTS, `nosniff`, `Referrer-Policy:
      no-referrer`, `noindex` and `Cache-Control: private, no-store`
      (`prompy_admin/proxy.ts`, `lib/security/headers.ts`, unit tested). No
      inline `style` attributes. A deployment may only use its own database:
      `ADMIN_DB_ENVIRONMENT` must be `production` on Vercel production and
      `test` on previews and local runs, else the site answers 503
      (`lib/server/env-rules.ts`). No secret-looking `NEXT_PUBLIC_` variable.
      Error pages show a digest, never the error text. The admin site runs no
      migrations. Staff sign-in is the next item; permissions and the audited
      write pipeline come with #43.
- [ ] **Admin database role** (`prompy_admin_site`, issue #41; staff login tables from #42). The admin
      site connects only with this role, never the owner string. It reads
      named views with named columns (no password, token, payload or prompt
      text), has no table writes, and runs only the listed `SECURITY DEFINER`
      functions (search path pinned with `pg_temp` last, EXECUTE revoked from
      PUBLIC). Prompt text is read only through
      `prompy_admin_read_revision_body`, which checks the actor and audits
      every read (in the caller's own transaction: the site must call it in
      autocommit, a caller that rolls back loses the audit row; accepted by
      the owner for now, revisit with #43). Search re-index and retry run
      only through audited admin-only wrappers. Any new admin grant is a new migration plus a line in
      `prompy/docs/admin-database.md` and in `tests/integration/admin-role.test.ts`;
      payment webhook payloads are never exposed, only the summary view.
- [ ] **Admin website sign-in** (issue #42, Better Auth, tables `admin_*`
      separate from the member tables, so a member session is never valid
      here). Invite-only: no sign-up. A login exists only for a Prompy
      account whose role is reviewer, admin or superadmin; the role is read
      from `user.role` (view `admin_staff_access`) on **every request**, so a
      demotion, ban or email change ends access at once (a trigger also
      deletes the sessions). Two steps: email and password, then a 6-digit
      code emailed through Resend (5 minutes, single use, stored hashed, 5
      wrong tries kill it, 10 wrong in a row lock the login 15 minutes, one
      email a minute and five an hour per login). No authenticator app and no
      backup codes. The password alone never creates a session
      (`two_factor_enabled` is CHECK-forced true, and the flow refuses a
      session that has no second step). 5 wrong passwords lock the login 15
      minutes, doubling to a day. Same answer and similar work for an unknown
      email, a member without a login, a locked or demoted login (no user
      enumeration). Sessions 8 hours absolute, 30 minutes idle, no cookie
      cache, `__Host-` `Secure` `HttpOnly` `SameSite=Strict` cookies. No public
      `/api/auth` route: Better Auth is only called from our own functions,
      behind our limits, which are kept in the database (`admin_rate_limit`).
      Risky actions need a code confirmed in the last 10 minutes (step-up).
      Emailed links use `ADMIN_URL`, never a request header; invite (24 h) and
      reset (60 min) tokens are 256-bit, single use, stored only as a hash.
      Only the superadmin (set only by the owner with `npm run auth:set-role`)
      can invite staff or change reviewer/admin roles, through audited
      database functions; nobody can change the superadmin. Sign-in activity
      goes to the append-only `admin_auth_event` (email only as a hash, kept 180
      days). The admin role may write only the `admin_*` login tables
      (`tests/integration/admin-role.test.ts` lists them). Mailbox compromise
      plus the password is the weak point: staff mailboxes need their own
      two-step sign-in.
- [ ] **Every admin write uses `adminAction`** (issue #43,
      `prompy_admin/lib/server/admin-action.ts`). One permission from the table
      in `lib/auth/permissions.ts` per action; the wrapper checks, in order,
      same origin, the session and the person's current role, the permission
      (before the input is read), a code confirmed in the last 10 minutes for
      destructive actions, the input (zod, unknown keys refused, caps), a
      30-a-minute write limit, then one database function in one transaction;
      unknown errors show a plain message and log only the error type. A unit
      test checks every action against every role and fails if an admin Server
      Action file exports a function that does not go through the wrapper. The
      database functions check the actor's role again. Reviewers may review and
      take prompts down; only admins restore; a reviewer never acts on their own prompt, an admin
      or the superadmin may and the audit entry is marked `ownPrompt`;
      only the superadmin manages staff. Hiding a button is never the gate.
- [ ] **Admin review screens** (issue #47). Reviewers, admins and the superadmin
      only (`review.decide`; the text needs `prompt.read_text`). The review page
      reads details from read-only views with named columns, never the prompt
      text; the text comes only from `prompy_admin_read_revision_body`, one
      version at a time, so every open writes `revision.body_view` (two for an
      update: the new and the live version). Text is rendered as plain text
      (React escapes it; no HTML, no markdown), is never in a URL, and the page
      sends `no-referrer`. The reviewer id is always the signed-in person, never
      a form field. Notes are capped at 2,000 characters in the form, the schema
      and the database. Reject also needs an explicit confirmation field. The
      queue's filters and cursor are validated, and the cursor is a signed-off
      shape (timestamp and UUID only). Each decision is bound to the submission
      the reviewer loaded (hidden `submittedAt`, checked in SQL under the
      decision lock by `prompy_admin_review_*`), so a version withdrawn, edited
      and submitted again cannot be decided from an old tab. The admin role may
      run only those bound wrappers, not the unbound `prompy_review_*` functions.
      Message lookups from the address use own keys only. The old `/moderation`
      page is gone.
- [ ] **Audit viewer** (issue #44). The admin role cannot read `audit_log` or
      the `admin_audit_log` view; it reads the log only through
      `prompy_admin_audit_page`, `_actions`, `_export` and
      `prompy_admin_auth_events_page`, which check the asker in SQL: an admin or
      superadmin sees everything, a reviewer only their own entries (any actor
      filter they send is ignored), anyone else is refused. Staff show by handle
      and name, never email. Entry details are shown as escaped plain text with
      secret-looking keys hidden (nothing secret is written on purpose). Filters,
      dates and cursors are validated before use. The staff sign-in tab is for
      admins only and shows an unknown login as a 10-character hash. CSV export
      is admin only, needs a fresh emailed code, is capped at 5,000 rows with
      details cut at 300 characters, neutralises spreadsheet formulas, and the
      database function writes the `audit.export` entry in the same statement
      that reads the rows. Entries stay append-only (no UPDATE or DELETE right).
- [ ] **Admin user directory** (issue #45). Admins only (`user.view`; addresses
      and browsers need `user.view_network`, also admin-only). Data comes only
      from views (`admin_user_overview`, `admin_user_login_methods`,
      `admin_user_sessions`, `admin_user_follows`, `admin_user_activity`,
      `admin_prompt_overview`, `admin_order_overview`), never the user, account
      or session tables: no password hash, provider token, provider account id
      or session token. Search is a bound parameter with `%` `_` `\` escaped, 2 to
      80 characters, never logged. Filters, dates and the cursor are validated.
      Opening a user page writes `user.view` through
      `prompy_admin_audit_user_view` (admins only, in SQL) before anything is
      read; the directory list is not audited. The page sends `no-referrer`, shows
      initials instead of loading an avatar from an outside host, and caps the
      follow lists at 50. Read-only: bans and role changes come in a later issue.
- [ ] **Payments (issue #15).** Access comes only from `recordPayment`, called
      by a signature-verified webhook or a server-side fetch from the provider;
      the browser result, return URL and query string are never trusted. The
      webhook verifies the HMAC over the exact raw bytes in constant time before
      parsing, caps the body at 256 KB, returns no bodies, and sits outside the
      sign-in gate only for `/api/webhooks/`. Events are deduplicated by the hash
      of the signed body; the payment amount and currency must equal the order's
      exactly (otherwise nothing is granted and it is audited). The price, fee
      and revision come from the database inside the checkout transaction, never
      from the browser; checkout and confirm are rate limited and buyer-only
      (another person's order is a 404). Provider keys are server-only, production
      keys are refused outside a production deployment, the SDK's telemetry is off,
      stored webhook payloads are trimmed summaries (no names, emails, phones or
      card or UPI details), and error text is a short code. The database triggers
      still refuse a paid order without a captured payment for the exact amount.
      A lost dispute is kept on the order even if it arrives before the payment, and
      an out-of-date open order is replaced only after the provider confirms it is
      closed, so two live payment sessions never exist for one prompt.
- [ ] **Admin member actions** (issue #46). Ban, unban, sign out everywhere and
      the official mark: admins only, each with a fresh emailed code, each through
      `adminFormAction` and one audited database function
      (`prompy_admin_ban_user`, `_unban_user`, `_sign_out_user`, `_set_official`)
      that checks the actor in SQL and locks the user row. Rules enforced in SQL:
      nobody acts on their own account; the superadmin account can never be banned
      or signed out; staff accounts (reviewer, admin) can be banned or signed out
      only by the superadmin; a ban needs a reason of at most 500 characters and an
      end in the future within 366 days; stale changes are refused. A ban deletes
      the member's sessions in the same transaction, and an existing trigger ends a
      staff member's admin-site sessions. The member sees only the fixed
      "suspended" message, never the staff reason (checked in a main-app test, which
      also checks that an expired ban lifts at the next sign-in). Role changes are
      not here: they stay on the superadmin-only Staff page. Review fixes (migration
      `20261216030000_admin_user_actions_review_fixes`): banning or signing out a staff
      account deletes their admin-site sessions explicitly (the trigger fires only when
      role, banned or email change, so a sign-out and a re-ban over an expired ban
      missed it), and an unban is bound to the ban the admin was shown (a hash of its
      reason and end, compared under the target lock; the role runs only
      `prompy_admin_unban_bound`, not the unbound `prompy_admin_unban_user`). Message lookups from
      the address use own keys only (the Staff page had the same inherited-key bug
      and is fixed too).
- [ ] **Admin prompt directory** (issue #48). Reviewers, admins and the superadmin
      (`prompt.view`). Data comes only from views (`admin_prompt_overview`,
      `admin_prompt_revisions`, `admin_prompt_decisions`, `admin_prompt_reports`,
      `search_index_status`, `admin_order_overview`): never prompt text (that stays
      on the audited review page), never an email (people show by public handle),
      and a reporter's free text is cut at 1,000 characters. Search is a bound
      parameter with `%` `_` `\` escaped, 2 to 80 characters, never logged; filters
      and the cursor are validated. Takedown (reviewer and above) and restore (admin
      only) each need a fresh emailed code, go through `adminFormAction` and the
      existing audited functions `prompy_moderation_archive` / `_restore`, which
      check the actor and the rules in SQL (reason required and at most 500
      characters, own prompts refused, stale changes refused). The page offers
      restore only for staff takedowns, never an owner's own archive. A staff
      takedown removes buyer access (only an owner's own archive keeps it). Review
      fixes (migration `20261216050000_admin_prompt_directory_review_fixes`): a
      takedown now takes only a *published* prompt, checked under the row lock (so a
      stale form cannot turn an owner's archive into a staff takedown or overwrite an
      earlier takedown's reason), and a restore is bound to the takedown the admin was
      shown (a hash of its reason and time, compared under the lock; the role runs
      only `prompy_admin_restore_bound`, not the unbound `prompy_moderation_restore`).
- [ ] **Wallet (issue #85).** Money moves only through `applyEntry` in a
      transaction with a unique idempotency key; never update `wallet` balances or
      edit `wallet_entry`. Top-up money must never become withdrawable.
      A top-up adds balance only from a verified webhook or the provider's API,
      for the exact amount.
- [ ] **Buying (#87).** Price and fee come from the database; wallets are locked
      in one order; debit, credit, order and access commit together. A spend
      balance below zero counts against earnings, and withdrawals (#90) must
      subtract it too.
- [ ] **Paid listings (#88).** Eligibility is checked on the server at draft save and
      submission; the editor only displays it. Stars can be farmed with extra
      accounts, so review stays the final gate.
- [ ] **Payout details (#89).** Sealed with a public key; only the admin server can
      open them. Only the masked summary is sent back; values are never logged.
- [ ] **Withdrawals (#90, #93).** Money is held under the wallet lock; staff
      functions refuse stale pages (an admin may handle their own request; it is marked `ownRequest`), a reference is used
      once, reject returns the money in the same transaction; reveal, approve,
      reject and pay need a fresh code and are audited.
- [ ] **Secrets stay server-side**, by name only in docs.

## Bug classes found in review (CodeRabbit), with the fix pattern

From PR #26 (prompt editor) and PR #27 (details page). All were fixed.

| Class | What went wrong | Do this instead |
| --- | --- | --- |
| Body size limit | Size checked after reading the whole body | Read in chunks and stop at the limit |
| Cross-user data leak | Tag options in the editor included other users' private draft tags | Only offer tags from the caller's own drafts or published public prompts |
| Race on quota / create | Quota check and insert were separate, so parallel requests passed | Serialize per owner (lock) inside the same transaction; check-and-write in one statement |
| Read after commit | Created draft read back after the transaction | Read inside the transaction |
| Type confusion | Object price coerced to a string before validation | Check the type before converting |
| Silent data loss | Non-Latin tag names dropped by the slug function | Generate a stable fallback slug; refuse true clashes with a clear message |
| Slug reuse across kinds | Same slug reused for a tag of another kind | Check kind before reusing |
| Stale async responses | Older autosave or request result overwrote newer state or URL | Apply only the newest response; ignore obsolete ones |
| Lost edits on navigation | Switching drafts discarded unsaved edits | Guard navigation; warn before leaving |
| Migration parent moves | A variant or variant body could move to another parent | Trigger forbids changing the parent; check source on update |
| Cross-row consistency | Example's variant could belong to another revision | Trigger keeps related rows on the same revision |
| Data shown from two sources | Catalog cards linked to pages that did not exist in the DB | One source of truth per page; hide cards without a target |
| Money formatting | Fractional prices rounded away | Keep minor units; format with and without decimals correctly |
| Accessibility | Tab widget missing keyboard and panel behavior; input not tied to label; focus ring removed | Native elements or full ARIA pattern; visible focus |
| Layout overflow | Long model names widened a phone panel | Clamp widths, allow wrapping |
| Invisible states | Library lists filtered by a few statuses, so prompts in review, sent back or archived disappeared | Split lists so every status lands in exactly one; test it against every status |
| Lock upgrade deadlock | A planned `FOR SHARE` guard followed by a count update would deadlock two people starring the same prompt (found while planning issue #10) | Take the strongest lock the transaction will need first; lock many rows in a fixed order |

PR #28 and PR #29 plans included a table mapping each class above to how the
change avoids it. Keep doing that in plans.

## Known incidents

- **Sign-out 403 / Google `redirect_uri_mismatch` (2026-12-13).** Production
  trusted only the apex domain while Vercel redirects to `www`. Fix:
  `BETTER_AUTH_URL` is the `https://www.prompy.tech` origin and the Google
  redirect URI is registered for `www`. Changing the env needs a fresh deploy
  (see `architecture.md`).

- [ ] **Admin hubs and tags** (issue #49). The admin role still has read-only access
      to `hub` and `tag`; changes go through four audited `SECURITY DEFINER`
      functions (`prompy_admin_hub_upsert`, `_hub_delete`, `_tag_rename`,
      `_tag_delete`) that check the actor (an unbanned admin or superadmin) in SQL,
      lock the row, refuse a stale change (a hub by its `updated_at`, a tag by the
      name that was loaded) and write the audit entry in the same transaction. Adding
      and editing need `taxonomy.manage`; deleting also needs a fresh emailed code
      (`taxonomy.delete`). Slugs never change (database trigger), a new hub's slug is
      checked in SQL by the table rules, a tag rename must keep the same slug (rule
      copied from the main app and compared with the app's own file in a test), tag
      kind is never sent or changed, and a hub picture comes only from the four
      shipped file names (the database pattern is the second wall). Refusals show
      fixed messages, never raw database text.
- [ ] **Request a hub** (`prompy/docs/hub-requests.md`). `POST /api/me/hub-requests` uses
      `withAuth`, a 8 KB body cap and a strict two-field schema (`name`, `reason`; a
      `status` or `requesterId` is refused). The requester is the session user, status is
      always `open` on creation (trigger), and the database repeats the length checks, the
      repeat key, the "name is already a hub" refusal and the limit of 3 open requests
      (serialised per member). New requests are limited to 5 per 24 hours. A member lists
      only their own requests and sees the admin's note only once decided. The admin site
      reads the queue through `admin_hub_request_queue` (requester handle for staff only) and
      decides through `prompy_admin_resolve_hub_request` (admins only, stale-checked, audited
      as `hub_request.resolve`); the role never writes `hub_request`. The request panel
      must not be a `<form>` (it sits inside the editor's form; a unit test checks it).

- [ ] **Admin search operations** (issue #50). The Search index page reads only the
      existing status, job and log views (short reasons and counts, never vectors,
      embedded text, provider responses or emails) and a new `admin_search_budget`
      view that shows only today's token count. Re-indexing one prompt, retrying
      failed jobs and Run now need the admin role; re-indexing everything or dropping
      and re-embedding (`search.force`) also needs a fresh emailed code, because it can
      spend the daily budget. Re-index and retry are the audited wrappers from #41;
      Run now writes `search.run_now` (counts only, bounded) through
      `prompy_admin_search_log_run`, which takes integers and a flag and cannot write
      free text. Run now is limited to one a minute per admin. Its secret
      (`SEARCH_ADMIN_SECRET`) and the app's address are read on the admin server only,
      sent only in the Authorization header of a server-to-server call (https, no
      redirects, 55 s timeout), never put in a result, error, log or page; the route's
      answer is accepted only as bounded whole numbers.
      Review fixes: the redirect helper now merges the notice or error into an existing
      query string (a shared `withParam`, tested), the prompt page's re-index form posts
      only its target (the strict schema still refuses extra fields), and the log's
      title search goes through the existing status view.
- [ ] **Cron run log** (issue #51). `cron_run` is written only through
      `prompy_cron_run_start` / `_finish` / `_prune` (SECURITY DEFINER, EXECUTE revoked
      from PUBLIC, not granted to the admin role), with CHECKs on the job name, trigger,
      status, error length (200), counts shape and size, and finish order. Counts keep
      whole numbers and flags only, and a failed run stores the error's class name,
      never its message (which could hold a token or a URL). Recording is wrapped so a
      logging failure writes one plain log line and never fails the cron or "Run now".
      The admin role reads two views only (`admin_cron_runs`, `admin_job_overview`: no
      payloads, no per-job errors); the Cron and jobs page is admin-only
      (`jobs.view`) and read-only. The missed-run badge counts only finished scheduled
      runs, so a manual run cannot hide a broken schedule.
- [ ] **Overview dashboard** (issue #52). Read-only, no migration and no new grant:
      it reads only views the admin role already had (`admin_user_overview`,
      `admin_user_login_methods`, `admin_prompt_overview`, `review_queue`,
      `admin_prompt_reports`, `search_embedding_jobs`, `admin_search_budget`,
      `admin_cron_runs`). Sections follow the existing permissions (reviewers get the
      content and reports tiles only; user, search, jobs and commerce tiles need
      `user.view`, `search.operate`, `jobs.view` and `commerce.view`), and a section a
      role cannot see is not queried at all. Only counts, dates and fixed labels reach
      the page: no emails, names, prompt text or error text. The samples switch is a
      plain `?samples=1` flag read as on/off only.
- [ ] **Reports queue** (issue #53). The admin role reads three views
      (`admin_report_queue`, `admin_report_detail`, `admin_content_matches`) and runs two
      `SECURITY DEFINER` functions (resolve, and admin-only bulk dismiss); it has no write
      grant on `report`. Reporter identity is a handle and is shown on staff pages only. A
      resolution is bound to the report's `updated_at`, so a stale form never overwrites
      another reviewer; the note text is not copied into the audit entry; the prompt text on
      the report page is read through the audited `prompy_admin_read_revision_body`; the
      duplicate check shows other prompts but never the content hash. A staff member never
      sees reports about their own prompts (queue, counts, report page, reporter list), so a
      reviewer who is also a creator cannot learn who reported them; the database also
      refuses their resolving one, one by one or through bulk dismiss (migration
      `20261217040000_admin_reports_queue_fixes` closed a hole where bulk dismiss compared the
      actor only with the reporter).
- [ ] **Test records** (issue #54). `revision_test` is append-only (trigger; only the
      tester can be cleared when an account is deleted) and the admin role has no write
      grant on it; it reads two views and runs `prompy_admin_record_test`, which checks
      the actor, the version's state, the day (UTC, not future, not before the version),
      the model name (80), the notes (1,000, no control characters) and the outcome, and
      audits the record. The tester is the function's actor, never a form field; `back`
      and `promptId` on the form only choose where the person lands. A record is bound to
      the version's submission (`submission_at`; migration
      `20261217050000_admin_test_records_bound`): the form carries the `submitted_at` it was
      opened with, the function refuses a stale one under a row lock, and labels count only
      records for the current submission, so withdrawing, editing and resubmitting a version
      starts it untested.
- [ ] **Orders and revoke** (issue #55). The admin role reads the order, payment, refund and
      webhook views only (never the raw tables or a webhook payload) and has no write grant on
      any commerce table. `prompy_admin_revoke_entitlement` is the only change: admin only,
      reason chargeback, fraud or staff, refuses an entitlement already revoked or changed since
      the page was opened (`prompy_entitlement_stale`) and the admin's own purchase
      (`prompy_entitlement_self`), writes the audit entry with ids and the reason (no email or
      note), and the page needs a fresh emailed code. A revoked entitlement stays revoked (trigger
      `entitlement_moves`); there is no grant and no refund action. Sales and purchase history
      show only to admins (`commerce.view`), not reviewers.
- [ ] **Security page** (issue #57). Admins only (`security.view`); addresses and browsers are
      shown to admins only and never put in a URL. The admin role reads three views (staff
      sessions without the token, security changes without the entry's data, daily sign-in
      counts) and one admin-checked function (`prompy_admin_signin_attention`); no new write
      grant. `prompy_admin_revoke_staff_sessions` checks the actor's role and the target's role in
      the database: an admin may sign out a reviewer, only the superadmin an admin, never the
      superadmin or oneself, and it audits the target role and session count. The lockout email
      is sent only when email is configured, at most once per person per hour, to other active
      admins, with no address, IP or password in it. Staff sign-in records are deleted after 180
      days by the daily job (`prompy_admin_purge_auth_events`, owner only, never below 30 days).
- [ ] **Launch review** (issue #58). The route and action checks, the no-secrets scan of tracked
      files and the header check are tests or scripts (`prompy_admin/tests/unit/launch-review.test.ts`,
      `npm run check:headers -- <url>`). The production grants were checked read-only on 2026-12-19: the
      role reads only the listed views and its own eight login tables, runs only the listed definer
      functions, writes only the eight login tables, has no superuser, create or bypass-RLS rights, and
      every `prompy_` definer function pins its search path. Open for the owner before the domain is
      enabled: header check on the live domain, GitHub secret scanning, Vercel Deployment Protection,
      Production-only environment values, the first superadmin, and signing
      `prompy_admin/docs/launch-checklist.md`. Runbooks: `prompy_admin/docs/runbooks.md`.
- [ ] **Security page review fixes** (issue #57, after review). The lockout email goes only to logins
      that pass the normal access rules (a banned admin is excluded), once per person per hour, from
      the request whose own lock event came first. `prompy_admin_revoke_staff_sessions` refuses a
      target who no longer holds a reviewer or admin role, even if a login row remains.
- [ ] **Self-review by admins**. Only an unbanned admin or superadmin may review, take down, test
      or handle reports about their own prompts (`prompy_staff_may_decide_own`, checked inside the
      database functions, never only in a page). The audit entry is marked `ownPrompt` by a trigger
      so it can be found, and shown with a badge. Reports about their own prompts stay hidden from a
      reviewer so a creator who reviews cannot learn who reported them.
- [ ] **Analytics page** (issue #98). Admins only (`analytics.view`); a reviewer gets the not-found page
      and no query runs. Read-only through views. The one new grant is SELECT on `admin_star_daily`:
      stars per prompt and UTC day, never who starred. The page shows counts and the titles of prompts
      that are public now, never emails, names, private titles or prompt text. A failed query logs only
      the section, error name and code.
- [ ] **Visit analytics pages** (issues #105, #106). Same admin-only check as Analytics, on every page.
      They read daily totals and two views with counts only, so no page can show what one visitor or member
      did. Prompts are named only while public and published. The new grant is SELECT on
      `admin_analytics_today` (today's counts, no keys).
- [ ] **Privacy notice** (issue #108). `/privacy` is public and is a promise: change it in the same pull
      request as any change to what is collected or how long it is kept.
- [ ] **Test orders** (issue #97). The payments environment comes from the server's own keys, never from the
      browser, defaults to `sandbox`, and a trigger refuses any later change. Every money total and paid
      count on the admin website must filter on `environment = 'live'`.
- [ ] **Analytics events** (issues #99, #100). `/api/events` is open to signed-out visitors by one exact
      exception in `proxy.ts`. It accepts our own origin only, 10 events and 8 KB at most, and only names,
      fields and values in `lib/analytics/catalog.ts`; the database repeats the name, length and shape checks.
      Nothing about the visitor is read from the body. Never stored: addresses, browser strings, emails,
      account ids, query strings, search text, prompt text or titles, ids of prompts that are not public.
      Keys are HMACs with a salt that changes daily. Staff, bots, Do Not Track and Global Privacy Control
      are dropped. It always answers 204 with no body. The admin role can read daily totals and collection
      status, and has no right on the raw tables.
- [ ] **Sending events** (issues #101, #102). The browser sends page patterns, never an address; from a
      sign-in link it reads only the wanted page's pattern and campaign tags, so a reset or verify token
      never leaves the page. An unlisted prompt's id is not sent, and a private prompt's use is an action
      with no id. Analytics must never delay, change or fail the action it describes.
- [ ] **Daily analytics job** (issue #103). `/api/internal/analytics-daily` is a sign-in exception by exact
      path and answers 404 without `CRON_SECRET`. Totals hold no keys or account ids. New analytics data
      needs a deletion rule in `daily.ts` and a line in `docs/analytics.md`.

- [ ] **Trending (issue #127).** `/trending` stays behind sign-in; only `/api/internal/trending` is a
      sign-in exception, by exact path, and it answers 404 without `CRON_SECRET`. `trending_rank` is
      written only by that job (one transaction per period, advisory lock, CHECKs on period, rank, counts
      and a 14-value non-negative `spark`); no route or form writes it. The page joins every row back to
      `prompt` and applies the public listing rule at read time (a takedown or ban shows at once), and
      builds cards through the card select, so no prompt text is read. Only stars from verified accounts
      count and a creator's own star is left out. Hot is cached by id and count only; cards and the
      weekly-top-5 filter are read fresh. The hub filter value is a bound parameter. Nothing new is collected.

## Payout keys and manual transfers

- Do not replace the payout key pair while withdrawal requests are open: saved
  details and requests are sealed with the old key and only one private key is
  configured. Keep the old key until every such request is paid or rejected.
- Rejecting an approved request asks the admin to confirm no money was sent.
  This is a reminder, not a lock: check with whoever is sending before rejecting.
- [ ] **Admin CSP in development.** Only `next dev` allows inline styles, for Next.js's own tools; production keeps
      the nonce. So an inline `style` that works locally is still blocked live: use classes.

- [ ] **Collected prompts (curation).** Only open licences that allow commercial reuse and changes are
  accepted, by the import script and a database CHECK; the source link on a card opens with
  `noopener noreferrer nofollow`; collected text is shown as plain text (never as HTML); publishing is
  admin-only and goes through the normal approval, so the audit trail is the same as for any prompt.

- [ ] **Header profile identity** (issue #137). The private profile response names
      its server-session user ID; the header accepts it only for the current
      client session. A refresh callback retained by a previous account must
      not abort current-account requests or publish their responses.

- [ ] **Creator example media** (issue #140). Validate image and output links on the server: absolute HTTPS, no credentials or whitespace, maximum 2048 characters after normalization. Rendering uses existing safe output components and no-referrer images/links; the server does not fetch supplied URLs. Only the session owner can edit an open revision, and media updates need the normal review before going live. An omitted media field from an older editor preserves stored media; explicit empty strings clear it.

- [ ] **Task collections (issue #143).** Membership matches topic tags on the
  published revision, combined with `publicPromptWhere`. Overview counts,
  title previews, homepage links and paginated details use the same rule.
  Never broaden to editing revisions, AI-tool tags, private folders, unlisted
  prompts or a hidden sample. Select card metadata only, never prompt bodies.
