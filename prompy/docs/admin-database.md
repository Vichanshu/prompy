# Admin website database access

The separate admin website (`prompy_admin/`) connects to the same Neon database
with its **own Postgres role, `prompy_admin_site`**, never with the owner
connection string. Migration `20261215010000_admin_database_role` creates the
role and everything below. `tests/integration/admin-role.test.ts` connects as
the role and fails if any grant here changes without this page changing too.

Plan and security model: `context/admin-website-plan.md` (issue #41).

## What the role is

- Created `NOLOGIN` by the migration. It has no superuser, create-database,
  create-role, replication or bypass-RLS right (a test checks this).
- Role defaults: `statement_timeout = 15s`, `idle_in_transaction_session_timeout
  = 30s`, `lock_timeout = 5s`, `search_path = public`. They apply when the role
  logs in.
- No `CREATE` on the `public` schema, no sequence rights, no table rights except
  the `SELECT` grants below, no `prisma migrate`.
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
update Vercel. To switch the role off, `ALTER ROLE prompy_admin_site NOLOGIN`.

## Every grant

### Read: admin views made for the admin website

| View | Shows | Leaves out |
| --- | --- | --- |
| `admin_user_overview` | id, name, email, verified, role, ban state (`is_banned_now` ignores an expired ban), handle, official flag, follower counts, prompt, star, paid-order and active-session counts | passwords, tokens |
| `admin_user_login_methods` | user id, provider (`credential`, `google`, `github`), linked date, `has_password` yes or no | password hash, access, refresh and id tokens, the provider's account id |
| `admin_user_sessions` | session id, user id, created, updated, expires, active flag, IP, user agent, impersonated by | the session token |
| `admin_prompt_overview` | prompt id, slug, owner, type, visibility, status, access, price, stars, takedown fields, published and newest version, title, hub | all prompt text |
| `admin_order_overview` | order, buyer, prompt, amount, status, provider order id, entitlement status and dates, payment count | |
| `admin_payment_log` | payment, order, buyer, provider payment id, status, amount, method, error code, captured date, refunded amount | |
| `admin_refund_log` | refund, payment, order, provider refund id, amount, status, reason | |
| `admin_webhook_log` | provider, event id, event type, status, error cut to 200 characters, received and processed times | the raw payload (customer and provider details) |

The commerce views return no rows until payments are connected (issue #15).

### Read: views and tables from earlier issues

| Object | From | Purpose |
| --- | --- | --- |
| `review_queue`, `review_history` | issue #11, `docs/review-admin.md` | review queue and decisions |
| `search_index_status`, `search_embedding_jobs`, `search_embedding_log` | issue #9, `docs/search.md` | embedding status, jobs and logs per prompt |
| `hub`, `tag` | issue #6 | public taxonomy data; changes go through functions added in #49, not table grants |

### Run: audited functions (all `SECURITY DEFINER`, `search_path = public, pg_temp`, EXECUTE revoked from PUBLIC)

| Function | Does |
| --- | --- |
| `prompy_review_approve(uuid, text, text)`, `prompy_review_request_changes(uuid, text, text, text)`, `prompy_review_reject(uuid, text, text, text)` | review decisions (`docs/review-admin.md`) |
| `prompy_moderation_archive(uuid, text, text)`, `prompy_moderation_restore(uuid, text)` | staff takedown and restore |
| `prompy_search_admin_reindex(uuid[], boolean)`, `prompy_search_admin_retry_failed()` | queue embeddings |
| `prompy_admin_read_revision_body(uuid, text)` | the only way to read prompt text: checks the actor is an unbanned `admin` or `reviewer`, returns the main text and each variant's text, and writes an `audit_log` row (`revision.body_view`) in the same transaction |

The helpers `prompy_admin_check_staff`, `prompy_review_check_reviewer`,
`prompy_review_lock` and `prompy_search_refresh` are not executable by the role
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
