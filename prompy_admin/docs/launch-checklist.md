# Admin website launch checklist (issue #58)

Done means every box is ticked with evidence, and the owner has signed below. The production domain
stays off until then. "Evidence" says where the proof lives so it can be checked again.

Status key: **Done** (checked and kept true by a test or script), **Owner** (needs the owner), **Pending
deploy** (needs the site live on its domain).

## A. Every route and server action (plan section 5)

| Check | Status | Evidence |
| --- | --- | --- |
| Every signed-in page calls `requireStaff` and checks a permission (the only open page is the step-up form) | Done | `tests/unit/launch-review.test.ts`, "every signed-in page checks the staff member's permission" |
| Every write is `adminAction` / `adminFormAction`: same-origin, session and role read now, permission, step-up for destructive actions, strict zod input, 30 writes a minute per person, one database function, audited | Done | `launch-review.test.ts` (each action file wraps its writes with a known permission and a schema); `tests/unit/admin-action.test.ts`; `tests/unit/permissions.test.ts` (matrix and the step-up list) |
| The database repeats every rule (role, ban, stale checks, audit row) so a bug in a page cannot widen access | Done | `prompy/tests/integration/admin-role.test.ts` and each feature's integration test, run on a Neon test branch |
| No raw HTML, no environment variables in pages or components, no database access from client code | Done | `launch-review.test.ts` |
| Sign-in: password then emailed code, 5 wrong passwords lock 15 minutes, no account enumeration, codes and invites stored hashed | Done | `tests/integration/sign-in.test.ts` |
| Responses to a press show it worked (loading screen, spinners, buttons disabled while sending) | Done | `tests/unit/loading-feedback.test.ts` |

## B. Database role (read-only checks on production, 2026-12-19)

| Check | Result |
| --- | --- |
| The role reads exactly the listed views and its own eight login tables, nothing else | Matches the list in `admin-role.test.ts` (49 objects: 41 views and the 8 login tables), none missing, none extra |
| The role runs exactly the listed SECURITY DEFINER functions | 35, matches the list, none missing, none extra |
| The role writes only `admin_account`, `admin_auth_event`, `admin_invite`, `admin_rate_limit`, `admin_session`, `admin_two_factor`, `admin_user`, `admin_verification` | Yes, and nothing else, no sequences |
| The role is not a superuser, cannot create databases or roles, bypass row security, replicate, or create objects in `public` or the database; it belongs to no other role | Yes |
| Every `prompy_` SECURITY DEFINER function pins `search_path` | Yes, none unpinned |
| Functions the role can run that are not SECURITY DEFINER | Only database extension functions (vector, citext) and two pure helpers, `prompy_review_note` (checks a note's length) and `prompy_is_staff_actor` (reads a session setting). No data access |
| `prompy_admin_` functions anyone (PUBLIC) can run | Only the two trigger functions, which cannot be called directly |
| The 180-day purge of sign-in records cannot be run by the role | Owner only (`prompy_admin_purge_auth_events`) |

## C. Dependencies, secrets and history

| Check | Status | Evidence |
| --- | --- | --- |
| `npm audit --omit=dev`: 0 known vulnerabilities in `prompy` and `prompy_admin` | Done 2026-12-19 | Re-run before each deploy (runbooks, section 7) |
| No tracked file holds a database password, Neon or Resend key, live payment key, private key or AWS key | Done | `launch-review.test.ts`, "no tracked file holds a real secret" |
| Git history has no Neon password (`npg_`) in any added line | Done 2026-12-19 | `git log --all -p -S"npg_"` filtered to long values found none; placeholders only |
| Secrets are written only into `.env.local` (git-ignored), Vercel settings and the Neon editor, never `context/` or chat | Done | `context/rules.md`; this test and review |
| Turn on GitHub secret scanning and push protection for the repository | Owner | Repository settings, Code security |
| Repository access: only people who should reach Vercel, Neon and Resend have it, with two-step sign-in on those accounts | Owner | |

## D. Headers, CSP and the domain

| Check | Status | Evidence |
| --- | --- | --- |
| Headers (HSTS, no-sniff, no referrer, noindex, DENY framing, COOP, Permissions-Policy), per-request nonce CSP without `unsafe-inline`, no-store caching, robots disallow all | Done in code | `tests/unit/headers.test.ts` |
| The same headers on the real domain | Pending deploy | `npm run check:headers -- https://<admin domain>` in `prompy_admin/`, attach its output |
| The domain `admin.prompy.tech` is not live yet (it does not resolve on 2026-12-19) | Pending deploy | Add the domain in Vercel, DNS in Cloudflare |
| Vercel Deployment Protection on previews | Owner | Vercel, admin project, Settings, Deployment Protection |
| `ADMIN_URL` is the https domain; `ADMIN_AUTH_SECRET`, `DATABASE_URL` (the role's), `RESEND_API_KEY` and sender, `SEARCH_ADMIN_SECRET` are set for Production only with their own values (Preview different) | Owner | Vercel, admin project |
| The first superadmin exists and signed in with an emailed code | Owner | `docs/runbooks.md`, section 1 |

## E. Database migrations

| Check | Status |
| --- | --- |
| Every admin migration (#41 to #57) is on production, each applied after a backup branch and approval | Done (see `context/chat.md`) |
| The only differences between the migrations and production are the unrelated payment-gateway changes | Done (`npm run db:drift`) |

## F. Runbooks

`docs/runbooks.md`: first superadmin, invite staff, rotate `ADMIN_AUTH_SECRET`, `SEARCH_ADMIN_SECRET`, the role
password and other keys, sign everyone out, restore from Neon, a compromised staff account, checks on a new
deploy. Written, not rehearsed: rehearse the restore (section 5) once on a Neon test branch before relying on it.

## Sign-off

- [ ] I have read the checklist and the open items marked Owner or Pending deploy are done.
- [ ] The production domain may be enabled.

Owner: ______________________  Date: ______________
