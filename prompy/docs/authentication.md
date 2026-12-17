# Authentication

Prompy uses [Better Auth](https://better-auth.com) with its Prisma adapter on the
Neon PostgreSQL database described in `prisma/README.md`.

## Pieces

| File | What it does |
| --- | --- |
| `lib/auth/server.ts` | Better Auth configuration (server only) |
| `lib/auth/client.ts` | Browser client (`authClient`) |
| `lib/auth/roles.ts` | Roles and permissions: `user`, `reviewer`, `admin` |
| `lib/auth/session.ts` | `getSession`, `requireSession`, `requirePermission` for server components |
| `lib/auth/redirect.ts` | `safeRedirect` and `signInHref` (same-origin redirects only) |
| `app/api/auth/[...all]/route.ts` | Better Auth HTTP endpoints under `/api/auth/*` |
| `proxy.ts` | Site-wide sign-in gate (see below) |
| `lib/server/api.ts` | `withAuth` wrapper for Prompy's own API routes (origin check, verified session, permission) |
| `lib/server/email.ts` | Verification and reset emails |
| `lib/server/profiles.ts` | Creates and updates the public `profile` row |
| `app/auth/*` | Sign in, register, forgot password, reset password, verify email |
| `components/settings-page.tsx` | Profile, sign-in methods, active sessions |

Database tables: `user`, `session`, `account`, `verification` and `rate_limit`,
plus Prompy's `profile`. Prisma model and field names are what the adapter expects;
tables and columns are snake_case.

## Flows

- **Register:** name, email, password (10 to 128 characters, with a letter and a
  number). Sign-up gives the same answer whether or not the email already exists.
  A `profile` row with a generated handle is created for every new user.
- **Verify email:** required before email/password sign-in. The link is valid for
  24 hours and signs the user in. Signing in unverified sends a fresh link.
- **Sign in / out:** email and password, Google or GitHub. Sessions are database rows in
  an HTTP-only, SameSite=Lax cookie (Secure in production). They last 7 days and
  refresh daily. There is no cookie cache, so revocation, bans and role changes
  apply on the next request.
- **Password reset:** the link is valid for 1 hour and works once. Resetting signs
  out every session. Requests for unknown emails get the same answer.
- **Sessions:** Settings lists active sessions and can sign out one device, all
  other devices, or this one.
- **Google:** shown only when `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are
  set. Redirect URI: `<BETTER_AUTH_URL>/api/auth/callback/google`. A Google
  identity links to an existing account only when both sides have verified the
  same email; signed-in users can also link Google from Settings.
- **GitHub:** shown only when `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` are
  set. Callback URL: `<BETTER_AUTH_URL>/api/auth/callback/github`. Same linking
  rules as Google; GitHub must share a verified email.
- **Roles:** stored in `user.role` (`user`, `reviewer`, `admin`, `superadmin`).
  Reviewing and administration happen on the separate admin website, not in
  this app (the old `/moderation` page was removed). Grant a role with
  `npm run auth:set-role -- you@example.com <role>`. Better Auth's admin endpoints
  are not served by this app, because administration lives on a separate site.
  Bans (`user.banned`, `ban_expires`) block sign-in.
- **Rate limits:** stored in `rate_limit`, so they hold across server instances.
  Sign-in allows 5 attempts a minute; sign-up, reset and resend are tighter.

## Email

`lib/server/email.ts` picks the first that is configured:

1. **Better Auth Infra** (`BETTER_AUTH_API_KEY`): its hosted `verify-email` and
   `reset-password` templates. The same key turns on the Better Auth dashboard plugin.
2. **Resend** (`RESEND_API_KEY` and `EMAIL_FROM`).
3. **Neither:** in development the email is printed to the server console with an
   "EMAIL NOT SENT" banner. In production email sign-up is disabled instead.

## Environment

See `.env.example`. `BETTER_AUTH_SECRET` (32+ random bytes) and `BETTER_AUTH_URL`
are required in production. On Vercel previews the deployment's own URL
(`VERCEL_BRANCH_URL`, `VERCEL_URL`) is used and trusted automatically; other
origins go in `BETTER_AUTH_TRUSTED_ORIGINS`.

## What is public

Only the landing page (`/`) and the `/auth` pages are open to visitors.
`proxy.ts` sends every other page to `/auth?next=<page>` until the visitor is
signed in with a verified email, then back to that page. A signed-in but
unverified account goes to `/auth/verify-email`. Prompy's API routes answer
`401` instead of redirecting and check the session again themselves. Better
Auth's own endpoints (`/api/auth/*`) and static files are not gated. Signed-in
visitors who open the sign-in or register page are sent on to `next` (or the
library).

## Not in this change

Stars, the private library, drafts and reports are now backed by Prisma/Postgres
server APIs. Two-factor sign-in, passkeys, account deletion and email change are
not enabled on the main app (staff sign-in on `prompy_admin/` uses mandatory 2FA).

## Email delivery (verification and password reset)

The app sends through Resend when `RESEND_API_KEY` and `EMAIL_FROM` are set in
its Vercel project (Production, and Preview if previews should send). Set
`EMAIL_FROM` to a sender on a domain verified in Resend, for example
`Prompy <no-reply@prompy.tech>`. Without them, production refuses to send (sign-up
says email is unavailable) and local development prints the message to the
console. The admin website uses its own `RESEND_API_KEY` and `ADMIN_EMAIL_FROM`
(see `context/architecture.md`), so each site's key can be revoked on its own.
