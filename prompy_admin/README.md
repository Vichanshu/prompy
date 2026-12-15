# Prompy admin website

The separate admin website for Prompy (issues #39 to #58). Plan and security
model: `../context/admin-website-plan.md`. It shares the Neon database with
`../prompy/` and never changes the schema: migrations live only in `../prompy/prisma/migrations`.

State: scaffold only (issue #40). One page, no staff sign-in, no data.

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
| `npm run db:generate` | Regenerate the Prisma client after the app's schema changes |

## Rules

- Previews and local runs use a Neon **test branch**, never production. The site
  answers 503 if `ADMIN_DB_ENVIRONMENT` does not match where it runs.
- No inline `style` attributes: the Content-Security-Policy blocks them.
- Read `node_modules/next/dist/docs/` before writing Next.js code (see `AGENTS.md`).
- Deploys run from GitHub Actions with the admin's own `VERCEL_ADMIN_TOKEN` and
  `VERCEL_ADMIN_PROJECT_ID` secrets (see `context/architecture.md`).
