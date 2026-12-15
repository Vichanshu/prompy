# Prompy admin website

The separate admin website for Prompy (issues #39 to #58). Plan and security
model: `../context/admin-website-plan.md`. It shares the Neon database with
`../prompy/` and never changes the schema: migrations live only in `../prompy/prisma/migrations`.

State: staff sign-in (issue #42) is built; there are still no data pages. Staff
sign in with email and password, then a 6-digit code emailed through Resend.
Only the superadmin invites people and chooses who is a reviewer or an admin.
Security details: `../context/security.md` ("Admin website sign-in").

### First sign-in (the owner, once per database)

1. In `../prompy/`: `npm run auth:set-role -- <your email> superadmin` (the account must exist with a verified email).
2. Here: `BOOTSTRAP_DATABASE_URL="<owner connection string>" ADMIN_URL="<admin address>" npm run admin:bootstrap -- <your email>`.
   It prints a single-use link (24 hours) to choose a password. Run it again to recover a locked-out superadmin.
3. Sign in; the code arrives by email. Invite others from the Staff page.

## Run it

```bash
cd prompy_admin
cp .env.example .env.local   # names only; keep ADMIN_DB_ENVIRONMENT="test" locally
npm install                  # also generates the Prisma client from ../prompy/prisma/schema.prisma
npm run dev                  # http://localhost:3100
```

| Command | What it does |
| --- | --- |
| `npm run typecheck` | Type check |
| `npm test` | Unit tests (Node's built-in runner) |
| `npm run build` | Production build |
| `npm run test:db` | End-to-end sign-in tests against a Neon **test branch** (`DATABASE_URL`); never run against production |
| `npm run admin:bootstrap -- <email>` | Owner-only: create the superadmin's login and print the invite link |
| `npm run db:generate` | Regenerate the Prisma client after the app's schema changes |

## Rules

- Previews and local runs use a Neon **test branch**, never production. The site
  answers 503 if `ADMIN_DB_ENVIRONMENT` does not match where it runs.
- No inline `style` attributes: the Content-Security-Policy blocks them.
- Read `node_modules/next/dist/docs/` before writing Next.js code (see `AGENTS.md`).
- Deploys run from GitHub Actions with the admin's own `VERCEL_ADMIN_TOKEN` and
  `VERCEL_ADMIN_PROJECT_ID` secrets (see `context/architecture.md`).
