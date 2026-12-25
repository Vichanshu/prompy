# Admin website database access

The separate admin website (`prompy_admin/`) connects to the same Neon database
with its **own Postgres role, `prompy_admin_site`**, never with the owner
connection string. Migrations `20261215010000_admin_database_role` and
`20261215020000_admin_database_role_review_fixes` (PR review: pending refunds,
audited search wrappers) create the role and everything below. `tests/integration/admin-role.test.ts` connects as
the role and fails if any grant here changes without this page changing too.

Plan and security model: `context/admin-website-plan.md` (issue #41).

## What the role is

- Created `NOLOGIN` by the migration. It has no superuser, create-database,
  create-role, replication or bypass-RLS right (a test checks this).
- Role defaults: `statement_timeout = 15s`, `idle_in_transaction_session_timeout
  = 30s`, `lock_timeout = 5s`, `search_path = public`. They apply when the role
  logs in.
- No `CREATE` on the `public` schema, no sequence rights, no table rights except
  the `SELECT` grants below and the staff login tables (next section), no
  `prisma migrate`.
- Views run with their owner's rights, so the role reads a view without any right
  on the tables behind it. Every view lists its columns by name, so a column added
  to a table later is not exposed by accident, and uses `security_barrier`.

## Setting up the login (once per database, by the owner)

The migration never sets a password. In the Neon console, SQL editor, as the
owner, on **each** branch that an admin site will use (production and the test
branch):

```sql
ALTER ROLE prompy_admin_site LOGIN PASSWORD '<a long random password>';
```

Then build the connection string for the admin Vercel project's `DATABASE_URL`
(Production: the production branch host; Preview: the test branch host) with
user `prompy_admin_site`. Keep it in Vercel only. Never put it in git, in
`context/`, or in a chat. To rotate, run `ALTER ROLE ... PASSWORD` again and
update Vercel. To switch the role off, run both statements, in this order:

```sql
ALTER ROLE prompy_admin_site NOLOGIN;
SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE usename = 'prompy_admin_site';
```

`NOLOGIN` stops new connections only; a connection that is already open keeps
its access until it ends, so the second statement closes it. Then check that
`SELECT count(*) FROM pg_stat_activity WHERE usename = 'prompy_admin_site'` is
0. (Neon's pooler may hold the role's connections open for a short while; run
the check again after a minute.)

## Every grant

### Read: admin views made for the admin website

| View | Shows | Leaves out |
| --- | --- | --- |
| `admin_user_overview` | id, name, email, verified, role, ban state (`is_banned_now` ignores an expired ban), handle, official flag, follower counts, prompt, star, paid live order and active-session counts | passwords, tokens |
| `admin_user_login_methods` | user id, provider (`credential`, `google`, `github`), linked date, `has_password` yes or no | password hash, access, refresh and id tokens, the provider's account id |
| `admin_user_sessions` | session id, user id, created, updated, expires, active flag, IP, user agent, impersonated by | the session token |
| `admin_prompt_overview` | prompt id, slug, owner, type, visibility, status, access, price, stars, takedown fields, published and newest version, title, hub | all prompt text |
| `admin_order_overview` | order, buyer, prompt, amount, status, provider order id, entitlement status and dates, payment count, bought version number and title, entitlement `updated_at` (the revoke page's version), `environment` (`sandbox` or `live`) | |
| `admin_staff_sessions` | session id, staff login id, Prompy user id, name, highest role, started, last seen, expires, address, browser, for sessions that have not expired | the session token |
| `admin_security_changes` | audit entries about bans, unbans, sign-outs, role changes, official marks, staff invites, removals and logins switched off, session revokes and entitlement revokes (last 90 days), with actor and target names | the entry's data |
| `admin_signin_daily` | staff sign-in events counted per UTC day and type for the last 31 days | addresses, browsers, who |
| `admin_star_daily` | stars that exist now, counted per prompt and the UTC day they were added (issue #98) | who starred; stars given by staff accounts |
| `admin_analytics_daily` | daily analytics totals: day, metric, dimension, label, total (issue #99) | the raw events, visitor and member keys |
| `admin_analytics_status` | days collection started, stopped or is missing events (issue #99) | the salts; the role has no right on any `analytics_*` table |
| `admin_analytics_today` | one row of counts for the current UTC day (issue #105) | any event row, key, page or prompt |
| `admin_curation_item` | one collected prompt with its source, licence, hub name, tags, status and who decided (curation). Unlike a creator's prompt, the text comes from open-licence sources, so it is read here as `prompt_text`; the column is not called `body` | |
| `admin_curation_counts` | curated prompts counted per status and source | |
| `admin_curation_publisher` | official, unbanned accounts a batch can be published as: user id, handle, display name | email and every other column |
| `admin_order_webhooks` | order id, webhook event row id, provider, event type, status, error cut to 200 characters, received and processed times, for the events whose payload holds the order's or one of its payments' provider id as a whole value | the payload itself |
| `admin_payment_log` | payment, order, buyer, provider payment id, status, amount, method, error code, captured date, `refunded_minor` (processed refunds only) and `pending_refund_minor` (refunds not yet processed; failed ones count in neither) | |
| `admin_refund_log` | refund, payment, order, provider refund id, amount, status, reason | |
| `admin_webhook_log` | provider, event id, event type, status, error cut to 200 characters, received and processed times | the raw payload (customer and provider details) |

The commerce views return no rows until payments are connected (issue #15).

### Read: views and tables from earlier issues

| Object | From | Purpose |
| --- | --- | --- |
| `review_queue`, `review_history` | issue #11, `docs/review-admin.md` | review queue and decisions |
| `search_index_status`, `search_embedding_jobs`, `search_embedding_log` | issue #9, `docs/search.md` | embedding status, jobs and logs per prompt |
| `admin_search_budget` | issue #50 | today's embedding token use (one row; the cap is in app code) |
| `admin_cron_runs`, `admin_job_overview` | issue #51 | every cron run with a display state (a run left `running` past 3 minutes shows as `did_not_finish`), and the background queue counted by kind and state (no payloads, no per-job errors) |
| `admin_report_queue`, `admin_report_detail`, `admin_content_matches` | issue #53 | one row per report with the prompt and a handle for the reporter (staff only), one report with the creator and reporter history, and other prompts with a version of identical text (the hash is never shown) |
| `admin_hub_request_queue`, `prompy_admin_resolve_hub_request` | request a hub | the members' requests for a new hub with a handle for the requester (staff only), how many members asked for the same name and whether a hub of that name exists; and the one admin-only function that accepts or declines an open request (stale-checked, note required to decline, audited as `hub_request.resolve`). The role never writes `hub_request` directly |
| `admin_revision_tests`, `admin_revision_labels` | issue #54 | every test record with the tester's handle, and per version whether it is Reviewed (an approving decision) and Tested (the newest record for at least one model is a pass); the app's labels (issue #18) should read the same rule |
| `hub`, `tag` | issue #6 | public taxonomy data; changes go through the #49 functions below, not table grants |
| `admin_platform_setting`, `admin_platform_setting_history` | issue #136 | the adjustable limits with their default and range, and the last changes from the audit log (`setting.update`) |
| `admin_hub_usage`, `admin_tag_usage` | issue #49 | hubs and tags with how many versions and published prompts use them |

### Read and write: the staff login tables (issue #42, migration `20261215030000_admin_staff_sign_in`)

The one exception to "no table writes". Better Auth must create sessions and
one-time codes, so the role has exactly these rights on the eight `admin_*`
tables, and on no member or content table:

| Table | Rights |
| --- | --- |
| `admin_user`, `admin_account`, `admin_two_factor`, `admin_invite` | SELECT, INSERT, UPDATE |
| `admin_session`, `admin_verification`, `admin_rate_limit` | SELECT, INSERT, UPDATE, DELETE |
| `admin_auth_event` | SELECT, INSERT (append-only: a trigger refuses UPDATE and DELETE, apart from the foreign key clearing its link when a login is deleted) |

Read-only views: `admin_staff_access` (is this login still allowed in: role,
ban and email read from the Prompy account on every request) and
`admin_staff_list` (the superadmin's staff page, no password hash).
`admin_account` holds the staff password hash and `admin_verification` holds
hashed one-time codes: they are readable because signing people in needs them,
so this role's connection string is as sensitive as a password store.

Audited functions, superadmin only (they check the actor, write `audit_log`):
`prompy_admin_invite_staff`, `prompy_admin_set_staff_role`,
`prompy_admin_remove_staff`, and from issue #43
`prompy_admin_set_login_disabled`, `prompy_admin_revoke_staff_sessions` and
`prompy_admin_reissue_invite` (migration `20261215040000_admin_permissions`).
That migration also lets a reviewer run the review and takedown functions;
`prompy_moderation_restore` additionally needs an admin or superadmin. The owner-only `prompy_admin_purge_auth_events(days)`
deletes sign-in records older than 180 days (not granted to the role).

### Read: review screens (issue #47, migration `20261215050000_admin_review_views`)

Read-only views for the review queue and review page, each listing its columns
by name with `security_barrier`: `admin_review_detail` (a version's details,
price change and owner state, never its text), `admin_review_variants`,
`admin_review_examples`, `admin_review_duplicates` (other prompts with the same
text hash) and `admin_creator_summary` (handle, counts and decision totals; no
email, login method or purchase). Prompt text still comes only from
`prompy_admin_read_revision_body`.

### Read: the audit log (issue #44, migration `20261215060000_admin_audit_viewer`)

The role still cannot read `audit_log`, and the new `admin_audit_log` view
(the log joined to the actor's handle and name) is owner-only too. The role
reads the log through four `SECURITY DEFINER` functions that check the asker in
SQL: `prompy_admin_audit_page` and `prompy_admin_audit_actions` (admin and
superadmin see everything, a reviewer only their own entries),
`prompy_admin_auth_events_page` (staff sign-in events, admins only) and
`prompy_admin_audit_export` (admins only; writes the `audit.export` entry in the
same statement that reads the rows, at most 5,000 rows, details cut at 300
characters).

### Read: the user directory (issue #45, migration `20261215080000_admin_user_directory`)

`admin_user_follows` (who follows whom, by handle and name) and `admin_user_activity`
(reports filed, reports about a person's prompts, active entitlements) join the
existing `admin_user_overview`, `admin_user_login_methods` and `admin_user_sessions`.
None has a password, token, session token or provider account id. The function
`prompy_admin_audit_user_view(actor, user)` (admins only) writes the `user.view`
audit entry when a user's page is opened.

### Run: member actions (issue #46, migration `20261216010000_admin_user_actions`)

`prompy_admin_ban_user(actor, target, reason, expires)`, `prompy_admin_unban_user(actor, target, note)`,
`prompy_admin_sign_out_user(actor, target, reason)` and `prompy_admin_set_official(actor, target, flag)`.
Each checks the actor is an unbanned admin or superadmin, locks the target's user row and writes its
audit entry (`user.ban`, `user.unban`, `user.sign_out`, `user.set_official`) in the same transaction.
Rules in SQL: not your own account; never the superadmin; staff accounts only by the superadmin;
a ban needs a reason (500 characters) and an end within 366 days; stale changes are refused. A ban
deletes the member's sessions, and for a staff account also its admin-site sessions (so does signing a
staff account out; migration `20261216030000_admin_user_actions_review_fixes`). Unbanning goes through
`prompy_admin_unban_bound(actor, target, note, expected)`, which refuses a ban replaced since the page
loaded (`prompy_admin_ban_version` returns the version the confirm page carries); the unbound
`prompy_admin_unban_user` is no longer runnable by the role. The helper `prompy_admin_check_user_target`
is internal and not granted to the role.
### Read: the prompt directory (issue #48, migration `20261216020000_admin_prompt_directory`)

`admin_prompt_revisions` (every version with its state and dates), `admin_prompt_decisions` (review
decisions with the reviewer's public handle and the notes) and `admin_prompt_reports` (reports with the
reporter's handle; free text cut at 1,000 characters) join the existing `admin_prompt_overview`. None has
prompt text or an email. Takedown and restore use the existing `prompy_moderation_archive` and
`prompy_moderation_restore`.

### Run: audited functions (all `SECURITY DEFINER`, `search_path = public, pg_temp`, EXECUTE revoked from PUBLIC)

| Function | Does |
| --- | --- |
| `prompy_admin_search_log_run(actor, claimed, done, retried, failed, budget_reached)` | records a Run now with counts only (bounded); checks the actor is an unbanned `admin`; writes `search.run_now` (#50) |
| `prompy_admin_hub_upsert(actor, id, slug, name, description, image_key, sort_order, is_active, expected)` | Adds a hub (id NULL) or edits one; an edit never touches the slug and is refused if `updated_at` is not `expected`; audits `hub.create` or `hub.update` (#49) |
| `prompy_admin_hub_delete(actor, id, expected)` | Deletes a hub; the foreign key refuses a used one; audits `hub.delete` (#49) |
| `prompy_admin_tag_rename(actor, id, name, expected)` | Changes a tag's display name, refused if the name is not `expected`; the slug trigger keeps the address; audits `tag.rename` (#49) |
| `prompy_admin_tag_delete(actor, id, expected)` | Deletes an unused tag; audits `tag.delete` (#49) |
| `prompy_admin_review_approve(uuid, text, text, timestamptz)`, `prompy_admin_review_request_changes(uuid, text, text, text, timestamptz)`, `prompy_admin_review_reject(uuid, text, text, text, timestamptz)` | review decisions bound to the submission time the reviewer saw; a version submitted again since is refused as stale. They call the unbound `prompy_review_*` functions (`docs/review-admin.md`), which the role can no longer run |
| `prompy_curation_edit(actor, item, expected, ..., decision, note)`, `prompy_curation_decide(actor, item, decision, note, expected)` | curation (migrations `20261223000000_admin_curation` and `..._fixes`): save a reviewer's edits to a collected prompt (with a decision, in the same transaction), and accept, reject, mark for a second glance or reopen it. Each checks the actor is unbanned staff, refuses a page that is out of date, and audits `curation.edit` / `curation.decide`. Accepting needs a hub and an About text |
| `prompy_curation_publish(actor, owner, limit)` | admin or superadmin only: creates a normal prompt of the chosen official account from each accepted prompt (oldest decision first, up to the limit), submits it and approves it through `prompy_review_approve`, so the decision and audit entry are the normal ones. One that cannot be published (no hub, text that already exists, a tag of another kind) stays accepted with the reason saved, and the rest still go out. Audits `curation.publish`. Its helpers (`prompy_curation_publish_one`, hash, placeholders, tag check) are not granted to the role |
| `prompy_admin_setting_set(actor, key, value, expected)` | admin or superadmin only (not a reviewer): sets one platform setting inside its range, or puts it back to the default with a NULL value; refuses a stale `expected` time; saving the same value changes nothing and writes no audit entry; audits `setting.update` with the label, before and after. Each change gets a version (`updated_at`) strictly later than the previous one |
| `prompy_moderation_archive(uuid, text, text)` | staff takedown; only a published prompt (stale otherwise) |
| `prompy_admin_takedown_version(actor, uuid)`, `prompy_admin_restore_bound(actor, uuid, expected)` | the restore the role runs: bound to the takedown the confirm page showed (stale otherwise); it calls `prompy_moderation_restore`, which the role cannot run directly |
| `prompy_admin_search_reindex(actor, uuid[], boolean)`, `prompy_admin_search_retry_failed(actor)` | queue embeddings. Wrappers that check the actor is an unbanned `admin` (reviewers are refused), call the search functions and write the `audit_log` row (`search.reindex`, `search.retry_failed`) in the same transaction. The role cannot run the underlying `prompy_search_admin_*` functions directly |
| `prompy_admin_read_revision_body(uuid, text)` | the only way to read prompt text: checks the actor is an unbanned `admin` or `reviewer`, returns the main text and each variant's text, and writes an `audit_log` row (`revision.body_view`) in the same transaction |

**Limit of the read audit.** The audit row is written inside the caller's own
transaction, as for every function here. Called as one statement (autocommit)
the read and its audit row commit together. A caller that opens a transaction,
reads, and rolls back also loses the audit row, and a database function cannot
commit outside its caller's transaction. So the admin site must always call this
function in autocommit, and the guarantee is only as strong as the site's own
code. The owner accepted this limit for now. A stronger boundary (for example a
committed access ticket checked before the text is returned) can be added with
the audited-action pipeline, issue #43.

The helpers `prompy_admin_check_staff`, `prompy_admin_check_admin`,
`prompy_review_check_reviewer`, `prompy_review_lock`, the unaudited
`prompy_search_admin_reindex` and `prompy_search_admin_retry_failed`, and
`prompy_search_refresh` are not executable by the role
or by PUBLIC. (`prompy_search_refresh` was open to PUBLIC before this migration;
only triggers, running as the owner, call it.)

## Never granted (the migration revokes everything first)

- `account` (password hashes, OAuth tokens), `session` (tokens), `verification`,
  `rate_limit`.
- `prompt_revision_body` and `prompt_variant_body` (read only through the
  function above), `example`.
- `payment_webhook_event`, `payment`, `refund`, `purchase_order`, `entitlement`
  (read only through the commerce views).
- `user`, `profile`, `prompt`, `prompt_revision`, `audit_log`, `job_outbox`
  (read only through views; the audit log viewer comes with issue #44).
- `INSERT`, `UPDATE`, `DELETE` or `TRUNCATE` on any table or view. Later admin
  actions (ban, role change, takedown and so on) are new `SECURITY DEFINER`
  functions that check the actor, lock rows, refuse stale changes and write
  `audit_log`; each one adds its own `GRANT EXECUTE` and a line here and in the
  test's list.

## Changing the grants

1. Add a new migration (never edit this one) and update this page.
2. Update `READABLE` or `RUNNABLE` in `tests/integration/admin-role.test.ts`.
3. Run `npm run test:db` and `npm run db:drift` on a Neon test branch, then ask
   the owner before touching production.

The test acts as the role with `SET LOCAL ROLE`, so it needs no password, and it
rolls back everything it creates.

### Reports (issue #53)

| Function | Who | What it does |
| --- | --- | --- |
| `prompy_admin_resolve_report(actor, report, status, note, expected)` | reviewer or admin | Sets one open report to `actioned` or `dismissed` with a required note (1 to 2,000 characters). Refused as stale if the report is no longer open or its `updated_at` is not `expected`; refused when the actor owns the prompt. Writes the audit entry (status, prompt, reason, note length, never the note). |
| `prompy_admin_bulk_dismiss_reporter(actor, reporter, note, ids)` | admin | Dismisses the listed reports that are still open, belong to that reporter, and (since migration `20261219020000_admin_self_review`) include the actor's own prompts (1 to 50 ids). Returns how many changed; one audit entry lists them. |

The admin role has no write grant on `report`; both functions are `SECURITY DEFINER` with a pinned search path and `EXECUTE` revoked from `PUBLIC`.
### Test records (issue #54)

| Function | Who | What it does |
| --- | --- | --- |
| `prompy_admin_record_test(actor, revision, submitted_at, model, tested_on, outcome, notes)` | reviewer or admin | Adds one append-only record to a submitted or approved version and returns its id. Refused for the actor's own prompt, a future day (UTC), a day before the version was created, a blank or over-80-character model name, notes over 1,000 characters, control characters, or an outcome other than `pass` or `fail`. Audited as `revision.test_record`. |

`revision_test` rows cannot be edited (trigger `revision_test_append_only`; the only change allowed is clearing the tester when that account is deleted), and the admin role has no write grant on the table.

**Bound to the submission (migration `20261217050000_admin_test_records_bound`).** A version keeps
its id when its owner withdraws it, edits it and submits it again, so a record tied to the id
alone could mark changed text as Tested. Each record now stores the submission it was made for
(`submission_at`, copied from the version's `submitted_at`). The record form carries the
`submitted_at` its page showed; the function locks the version row and refuses a different one
(`prompy_test_stale`). `admin_revision_labels` counts only records for the version's current
submission and reports the rest as `earlier_records`; `admin_revision_tests` marks each record
`is_current`. Earlier records stay as history. Recording the same result again right after it
(a double click) returns the existing record, but only when it is the newest record of the
version, so pass, fail, pass stays three records.

### Orders and revoke (issue #55)

| Function | Who | What it does |
| --- | --- | --- |
| `prompy_admin_revoke_entitlement(actor, entitlement, reason, expected)` | admin | Sets one active entitlement to `revoked` with reason `chargeback`, `fraud` or `staff` and returns the order id. Locks the row; refuses a reason outside those three (`prompy_entitlement_reason`), an unknown entitlement (`prompy_entitlement_not_found`), one already revoked or changed since the page showed it (`prompy_entitlement_stale`, bound to its `updated_at`) and the actor's own purchase (`prompy_entitlement_self`). Writes `entitlement.revoke` to the audit log with the order, prompt, buyer and reason. |

The admin role has no write grant on `purchase_order`, `payment`, `refund`, `entitlement` or
`payment_webhook_event`; the function is `SECURITY DEFINER` with a pinned search path and `EXECUTE`
revoked from `PUBLIC`. Nothing grants access: an entitlement exists only for a verified paid order.
The order stays paid after a revoke, nothing is refunded, and a revoked entitlement cannot be made
active again (trigger `entitlement_moves`); buying again needs a new order.

### Security signals (issue #57)

| Function | Who | What it does |
| --- | --- | --- |
| `prompy_admin_signin_attention(actor, days)` | admin | Staff who need a look in the last 1 to 30 days: a lock that began, 5 or more wrong passwords or codes, or a sign-in from an address not seen for them in the 30 days before (only for someone who signed in then). Returns the address for the last kind, so it checks the actor instead of being a view. |
| `prompy_admin_revoke_staff_sessions(actor, target)` | admin or superadmin | Signs a staff member out everywhere. An admin may do it for a reviewer; only the superadmin for an admin; never for the superadmin or oneself (`prompy_admin_superadmin_fixed`), and an admin acting on an admin gets `prompy_admin_not_superadmin`. Audited with the session count and the target's role. The target must still hold the reviewer or admin role, read under the row lock (migration `20261219010000_admin_security_fixes`); a removed person's leftover login row is refused as not found. It was superadmin-only before. |

Member signals (sign-up bursts, many accounts from one address, many active sessions) are plain
queries over `admin_user_overview`, `admin_user_login_methods` and `admin_user_sessions`, so they
need no new object. The owner-only `prompy_admin_purge_auth_events(days)` (never below 30) is now
called once a day by the main app's search-index job and its count is recorded in the run log
(`prunedSignIns`).

### Admins act on their own prompts (migration `20261219020000_admin_self_review`)

Every admin is also a reviewer, and the superadmin is also an admin. The old rule "nobody acts on their own
prompt" is now by role: a reviewer still cannot review, take down, record a test run for or resolve a report
about their own prompt; an admin or the superadmin can. `prompy_staff_may_decide_own(user)` (unbanned admin or
superadmin) decides it inside `prompy_review_check_reviewer`, `prompy_admin_resolve_report` and
`prompy_admin_record_test`. `prompy_admin_bulk_dismiss_reporter` (admin only) no longer skips the actor's own
prompts. The trigger `audit_log_mark_own` adds `"ownPrompt": true` to the audit entry of a review, takedown,
restore, test record or report resolution when the actor owns the prompt, so self-review can be found later.
Reports about their own prompts are still hidden from a reviewer (so they never learn who reported them) and
shown to an admin. Buying and revoking access to your own purchase stays blocked (`prompy_entitlement_self`).

The bulk dismiss writes one entry for the whole batch, so it marks `ownPrompt` itself (migration
`20261219030000_admin_self_review_fixes`), and only when a report it actually dismissed is about a prompt the
actor owns.

## Withdrawals and wallets (issues #90, #93, migration `20261219050000_withdrawals`)

Views: `admin_withdrawal_overview`, `admin_wallet_overview`, `admin_wallet_entries`,
`admin_topup_log`, `admin_creator_eligibility`. Functions (admins only):
`prompy_admin_approve_withdrawal`, `prompy_admin_reject_withdrawal`,
`prompy_admin_pay_withdrawal`, `prompy_admin_reveal_payout` (returns the sealed
value and writes an audit entry each time).

An admin may act on their own request; those audit entries carry `ownRequest`
(migration `20261219060000_withdrawals_admin_own`).
