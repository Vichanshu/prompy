# Admin website plan (`prompy_admin/`)

Status: **proposed, waiting for the owner's approval** (rule 1 in `rules.md`).
Written 2026-12-14 against `main` at `5cb8874` (PR #38 merged). Issue numbers
are listed in [roadmap.md](roadmap.md) under "Admin website".

The admin website is a separate Next.js app in `prompy_admin/`, next to
`prompy/`. It has its own login and its own deployment, and it uses the same
Neon database through a least-privilege Postgres role. It replaces the old
demo `/moderation` page in the app. It covers parent issue #16 and the admin
sides of #17 (reports), #18 (tested labels) and #15 (payments).

## 1. Ground rules (carried over from the app)

- **Schema changes come only from `prompy/prisma/migrations`.** The admin app
  never runs `prisma migrate`. Every table, view, function and grant it needs is
  a new migration in the app repo, tested on a Neon test branch first and
  applied to production only after the owner approves.
- **Writes go through database functions** (`SECURITY DEFINER`,
  `search_path = public, pg_temp`, EXECUTE revoked from PUBLIC and granted only
  to the admin role). Each function checks the actor, locks rows in a fixed
  order, refuses stale changes, and writes `audit_log` in the same transaction.
  The admin role gets no UPDATE or DELETE on content, user or commerce tables.
- **Reads go through admin views** that leave out secrets (password hashes,
  OAuth tokens, session tokens, verification values, raw webhook payloads,
  vectors).
- **No fake data.** Every number on every page comes from the database. A
  feature that is not live yet (payments) says so.
- Same stack and conventions as the app: Next.js 16 (read
  `node_modules/next/dist/docs/` first), React 19, TypeScript, Tailwind,
  Prisma 7 with `@prisma/adapter-pg`, Better Auth, `node:test`, small modules,
  no new test framework, no Claude attribution.

## 2. Architecture

```
GitHub repo
├─ prompy/          main app (www.prompy.tech), owns all migrations
└─ prompy_admin/    admin website (own Vercel project, own domain)
        │ DATABASE_URL = role prompy_admin_site (pooled)
        ▼
   Neon Postgres  ── admin_* views (read) ── prompy_admin_* functions (write)
        ▲
        │ DATABASE_URL = owner role (today)
   prompy app ── /api/internal/search-index (POST, SEARCH_ADMIN_SECRET)
        ▲
        └──── admin server calls "run embedding now"
```

- **Hosting:** a second Vercel project with root directory `prompy_admin`,
  deployed by a new job in `.github/workflows/deploy.yml` that runs only when
  `prompy_admin/**` changes. Suggested domain: `admin.prompy.tech`.
- **Environments:** production admin uses the production database. Preview
  deployments use a Neon test branch, never production, and sit behind Vercel
  Deployment Protection. Local development uses a Neon test branch.
- **Database client:** Prisma client generated from
  `../prompy/prisma/schema.prisma` (one source of truth) for typed rows, plus
  tagged `$queryRaw` for admin views and functions. No raw string SQL.
- **Rendering:** server components and server actions only for data. Nothing
  sensitive is cached: every admin response is `private, no-store`.

## 3. Staff sign-in (authentication)

- Better Auth (already used by the app) with its **own tables**
  (`admin_user`, `admin_session`, `admin_account`, `admin_verification`,
  `admin_two_factor`), created by an app-repo migration. Admin sessions are
  never valid on the main site and the reverse.
- **Only reviewers and admins can get in.** No public sign-up. A staff login
  exists only for a Prompy account whose `user.role` is `reviewer` or `admin`.
  The first admin is made with the existing `npm run auth:set-role -- <email>
  admin` in `prompy/`, then creates their admin-site login with a CLI script;
  later staff are invited by an admin, who sets the person's role and sends a
  single-use link that expires in 24 hours.
- **Email and password plus a mandatory emailed one-time code** (Better Auth
  `twoFactor` plugin, OTP option; owner's decision 2026-12-15: no authenticator
  app, no backup codes), sent through Resend. Passkeys optional later. No
  social login on the admin site. Recovery: the superadmin sends a new invite;
  if it is the superadmin, the owner re-sets the account with the owner
  connection.
- **Sessions:** 8 hours absolute, 30 minutes idle, database-backed with no
  cookie cache, cookie `__Host-` prefixed, `Secure`, `HttpOnly`,
  `SameSite=Strict`. Changing role, banning, disabling a staff login or
  resetting 2FA revokes all of that person's admin sessions at once.
- **Step-up:** destructive actions (ban, role change, takedown, entitlement
  revoke, staff invites) need a fresh TOTP code if the last one was more
  than 10 minutes ago.
- **Brute force:** rate limits per IP and per account in the database, the same
  generic error for unknown email and wrong password, temporary lockout after
  repeated failures, and every sign-in attempt recorded in `admin_auth_event`.
- **Link to the app account.** Each staff login is linked to one Prompy
  `user.id`. The role is read from that user's `user.role` on **every
  request**, never stored a second time, so demoting or banning someone in
  Prompy locks them out of the admin site at once. `audit_log.actor_id` and the
  review functions use the same id.

## 4. Roles and permissions (authorization)

Prompy has three roles, stored in `user.role` (`prompy/lib/auth/roles.ts`):

| Role | Admin website |
| --- | --- |
| `user` | No access. Every member, including creators. |
| `reviewer` | Reviews submitted prompts and handles content. |
| `admin` | Everything a reviewer can do, plus users, bans, roles, operations, commerce and the full audit log. |

A banned reviewer or admin has no access. Every server action declares one
permission; the wrapper refuses before any query runs, and the database
functions check the role again.

| Permission | reviewer | admin |
| --- | :-: | :-: |
| Overview (content tiles; admins also see users, jobs, commerce) | ✓ | ✓ |
| Review queue: approve, request changes, reject | ✓ | ✓ |
| Read full prompt text, examples and variants of submitted or reported prompts | ✓ | ✓ |
| Creator summary on the review page (handle, prompt history, past decisions) | ✓ | ✓ |
| Prompt directory, take down a published prompt (reason required) | ✓ | ✓ |
| Restore a staff takedown | | ✓ |
| Reports queue: dismiss or action | ✓ | ✓ |
| Record test runs (Reviewed and Tested labels) | ✓ | ✓ |
| Own audit entries | ✓ | ✓ |
| User directory and user details (email, login methods, purchases) | | ✓ |
| IP addresses and user agents | | ✓ |
| Ban / unban, sign a user out everywhere | | ✓ |
| Change roles (`user`, `reviewer`, `admin`), set `is_official`, invite staff | | ✓ |
| Hubs and tags | | ✓ |
| Embedding status and logs, cron logs, re-index, run now | | ✓ |
| Orders, payments, refunds, webhook logs, revoke an entitlement | | ✓ |
| Full audit log, staff sign-in events | | ✓ |
| Security page: sign-in summary, staff sessions, account changes, member signals (issue #57) | | ✓ |
| Sign a reviewer out everywhere | | ✓ |
| Sign an admin out everywhere | | superadmin only |

Rules: nobody acts on their own account (ban, role); a reviewer never
reviews, takes down, tests or handles reports about their own prompts, but an
admin or the superadmin may (every admin is also a reviewer, and the superadmin
is also an admin; the audit entry is marked `ownPrompt`); the last admin cannot be demoted or banned; only admins can
change roles or ban, and a reviewer cannot act on an admin.

**Change needed in the database:** the review functions from issue #11 accept
only `admin` reviewers (`prompy_review_check_reviewer`). A new migration lets
`reviewer` or `admin` decide reviews and take prompts down, and keeps restore
admin-only. This replaces the 2026-12-14 decision "reviewers are `admin`
users". Built in issue #43 (migration `20261215040000_admin_permissions`); the
full action x role table is `prompy_admin/lib/auth/permissions.ts`, with
`superadmin` as a fourth column that alone manages staff.

## 5. The action pipeline (every write)

`adminAction(permission, schema, handler)` in `prompy_admin/lib/server/`:

1. Valid admin session (DB lookup), 2FA enrolled, linked Prompy user is an
   unbanned `reviewer` or `admin` (read now, not cached).
2. Same-origin check (`Origin` header) on top of `SameSite=Strict`.
3. Permission check for that role against the matrix; step-up check for
   destructive actions.
4. Input validated on the server: types checked before conversion, unknown keys
   refused, lengths capped, ids are UUIDs, a reason required for destructive
   actions (500 characters max).
5. Per-staff rate limit (for example 60 writes a minute).
6. Call one database function in one transaction; the function re-checks the
   rules, locks, writes the change and the `audit_log` row.
7. Map function errors (`prompy_review_stale`, `..._not_found`, and new
   `prompy_admin_*` codes) to plain messages; never retry blindly.
8. Revalidate only the affected page; responses carry no secrets.

## 6. What staff can see (data exposure)

- **Never shown:** password hashes, OAuth tokens, session tokens, verification
  values, the `SEARCH_ADMIN_SECRET`, vectors, raw provider responses, card or
  bank details. Webhook payloads are shown as an allow-listed summary (event
  type, ids, amount, status), not raw JSON.
- **Login method** comes from `account.provider_id` (`credential`, `google`,
  `github`) through a view that exposes only provider, linked date and whether
  a password is set.
- **Full prompt text** (including paid text) is visible only to roles with
  "read full prompt text", is rendered as plain text, is never put in URLs,
  logs or caches, and each open is written to `audit_log`
  (`revision.body_view`).
- **IP addresses and user agents** only for admins.
- **Reviewers** see a creator's public summary and history on the review page,
  not their email, login methods, sessions or purchases.
- Admin pages send `X-Robots-Tag: noindex`, a strict CSP with nonces,
  `frame-ancestors 'none'`, `nosniff`, HSTS and `Referrer-Policy: no-referrer`.

## 7. Feature map

| Area | What staff get | Issue phase |
| --- | --- | --- |
| Foundation | App scaffold, deploy, DB role and views, staff sign-in with 2FA, roles and action pipeline, audit log viewer | A |
| Users | Directory with search and filters; user page with profile, verified email, **login methods**, sessions, prompts by status, stars, follows, reports, **purchase history**, audit trail; **ban / unban** (with expiry and reason), sign out everywhere, app role changes, official profile flag | B |
| Content | **Review queue** (approve / request changes / reject with notes, diff against the live version, duplicate check by content hash); prompt directory with takedown and restore; hubs and tags | B |
| Search and jobs | **Embedding status and logs** per prompt and model, job queue, re-index / force / retry, run now, daily budget use; **cron run logs** (new `cron_run` table) with missed-run alerts; job outbox by kind | C |
| Overview | Real counts: sign-ups, login method mix, review queue size and oldest wait, open reports, embedding backlog and failures, last cron run, orders when live | C |
| Trust | **Reports** queue and resolution (#17); test records for Reviewed and Tested labels (#18) | D |
| Commerce | **Orders, entitlements and purchase history**; **payments, refunds and webhook logs**; entitlement revoke. Read-only and labelled "not connected yet" until #15 | E |
| Security | Staff sign-in events, staff sessions, recent bans, sign-up bursts; security review and launch checklist | F |

### Wallet and withdrawals (planned, issue #93; decided 2026-12-19)

Not built. Withdrawal queue and request page, read-only wallet and ledger views,
and approve, reject, reveal payout details and mark paid (with the transfer
reference). Creators are paid by hand. Proposed rules, open to the owner's
change: admins and the superadmin only, not reviewers; step-up code to reveal,
approve or mark paid; no action on one's own request; payout details encrypted by
the app with a public key and readable only by the admin server; same pipeline as
other writes (audited `prompy_admin_*` functions, no table writes). Related
screens: top-ups in payment logs (#56), wallet purchases in orders, paid
publishing eligibility on the user page.

## 8. Database work in the app repo (migrations)

Each is its own migration inside the issue that needs it:

- Role `prompy_admin_site` created `NOLOGIN` in a migration; the owner sets the
  password and `LOGIN` in the Neon console (passwords never in git). Role
  defaults: `statement_timeout = 15s`, `idle_in_transaction_session_timeout`.
  **Built in issue #41** (`20261215010000_admin_database_role`), together with
  the user, prompt and commerce views, the payment log views and
  `prompy_admin_read_revision_body`; the grants are in
  `prompy/docs/admin-database.md`.
- Admin auth tables and `admin_auth_event`.
- Views: `admin_user_overview`, `admin_user_login_methods`,
  `admin_user_sessions` (no token), `admin_prompt_overview`,
  `admin_report_queue`, `admin_order_overview`, `admin_payment_log`,
  `admin_webhook_log` (summary only), `admin_cron_runs`, `admin_job_overview`.
  Existing views to grant: `review_queue`, `review_history`,
  `search_index_status`, `search_embedding_jobs`, `search_embedding_log`.
- Functions: `prompy_admin_ban_user`, `prompy_admin_unban_user`,
  `prompy_admin_revoke_sessions`, `prompy_admin_set_role`,
  `prompy_admin_set_official`, `prompy_admin_resolve_report`,
  `prompy_admin_record_test`, `prompy_admin_revoke_entitlement`, hub and tag
  functions. Existing ones to grant: `prompy_review_*`,
  `prompy_moderation_*`, `prompy_search_admin_*`.
- `cron_run` table plus `prompy_cron_run_start` / `_finish`, called by
  `/api/internal/search-index` and `npm run search:index`.

## 9. How the plan avoids past bug classes (`security.md`)

| Class | Avoided by |
| --- | --- |
| Cross-user data leak | Admin views expose allow-listed columns only; paid text gated by permission and audited |
| Race on quota / create | Functions lock rows in a fixed order; ban and role changes lock the user row |
| Stale writes | Optimistic `updated_at` checks (hubs, tags) and `prompy_review_stale` style errors; reload, never overwrite |
| Type confusion | Validate type before converting; ids must be UUIDs; amounts are integers in minor units |
| Body size | Server actions cap input size; notes and reasons length-capped in SQL too |
| Invisible states | Every list (users, prompts, reports, orders) is tested against every status value |
| Money formatting | Minor units end to end, shared formatter |
| Accessibility | Native elements, labelled inputs, visible focus, keyboard-usable tables |
| Secrets | Server-only env, never `NEXT_PUBLIC_`, admin role cannot read secret columns |

## 10. Open questions (recommended answer first)

1. **Staff sign-in:** decided: email + password + emailed code, invite-only,
   separate admin login tables linked to the Prompy account, plus a fourth
   role `superadmin` that alone manages who is a reviewer or an admin.
2. **Roles:** decided by the owner on 2026-12-14: `user`, `reviewer`,
   `admin` (section 4). Open: may reviewers take prompts down? Recommended yes,
   with restore left to admins.
3. **Domain:** `admin.prompy.tech` behind Vercel Deployment Protection on
   previews. *(Optional extra: IP allow-list on production.)*
4. **Paid prompt text:** visible to reviewers and admins while reviewing or
   handling a report, each view audited.
5. **IP addresses:** visible to admins only.
6. **Bans:** temporary or permanent, reason required, user is signed out at
   once, the user sees the reason on sign-in. Banned creators' prompts are
   already unlisted everywhere.
7. **Refunds:** none. The owner decided on 2026-12-15 (issue #14) that Prompy
   does not issue refunds; admins can only revoke an entitlement for a
   chargeback, fraud or a staff decision.
8. **Data retention:** keep `audit_log` forever, `admin_auth_event` and
   `cron_run` for 180 days.

## 11. Later (not in these issues)

Creator payouts and fees, account deletion and data export requests, staff
notes on users, announcements to users, bulk actions, a separate least-privilege
role for the main app (already a known gap in `roadmap.md`).
