# Prompy frontend prototype

Prompy is a prompt discovery, sharing, and marketplace prototype. Its terrain contour home page leads into task based hubs, public prompt examples, creator profiles, and a browser local creator workspace.

## Run locally

```bash
npm ci
cp .env.example .env.local
npm run dev
```

Set the environment variables described below before using authentication. Export `DATABASE_URL` in your shell and apply the auth schema migration to your PostgreSQL database:

```bash
psql "$DATABASE_URL" -f drizzle/0000_auth.sql
```

Open <http://localhost:3000>. Use `npm run typecheck` and `npm run build` before handing changes to the team. The app uses Next.js App Router, React, TypeScript, Tailwind CSS, and small route specific CSS files under `styles/`.

### Authentication setup

- `DATABASE_URL`: PostgreSQL connection string for the persistent Better Auth tables.
- `BETTER_AUTH_URL`: canonical site URL, including `http://localhost:3000` for local development.
- `BETTER_AUTH_SECRET`: unique secret of at least 32 characters; generate one with `openssl rand -base64 32`.
- `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`: Google OAuth credentials. Register `${BETTER_AUTH_URL}/api/auth/callback/google` as the authorized redirect URI.
- `RESEND_API_KEY` and `AUTH_EMAIL_FROM`: Resend API key and a verified sender for verification and password reset emails.
- `ADMIN_USER_IDS`: optional comma-separated account IDs that receive the admin role. Create and verify an account first, then find its ID with `SELECT id FROM "user" WHERE email = 'your-address';`. Admin access is also granted to users whose server-side role is `admin`; never accept role changes from the browser.

The `/auth` route supports email/password registration and sign-in, Google OAuth, email verification, and password reset. Sessions are stored in PostgreSQL and can be ended from `/settings`. `/moderation` requires the admin role and checks it on the server. Email/password accounts cannot sign in before verifying their email; new passwords must be at least 12 characters.

## What works in this frontend

| Area              | Route                                                                          | Prototype behavior                                                                                    |
| ----------------- | ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| Discovery         | `/`, `/explore`, `/hubs`, `/hubs/[slug]`, `/skills`, `/workflows`              | Sample catalog, task search, hub and access filters                                                   |
| Public content    | `/prompt/[slug]`, `/practice/[slug]`, `/creator/[slug]`, `/collections/[slug]` | Free prompt reading/copying, saved examples, author context, placeholder filling; locked paid preview |
| Personal space    | `/auth`, `/library`, `/create`, `/settings`                                    | Better Auth account/session; stars, private prompts and drafts remain browser-local previews            |
| Quality review    | `/moderation`                                                                  | Admin-role protected page; submission decisions and reports remain local previews                      |
| Purchase boundary | `/checkout/[slug]`                                                             | Price and purchase terms only; no payment or unlock                                                   |

All catalog entries, creators, examples, and prices are **synthetic sample data** from `lib/catalog.ts`. The visible star count is intentionally unavailable. Authentication is real, but stars, prompts, reports, and drafts are stored in browser storage, not on the server, and are not private storage. Avoid entering confidential data. No live AI, uploads, payment processing, seller payout, or semantic search service is connected. The search UI labels its keyword and curated hint fallback.

## Where to change things

- `lib/domain.ts` defines the public and local resource shapes. Paid public listings cannot have `promptText`.
- `lib/catalog.ts` holds sample hubs, creators, collections, and listings. Replace this module with server data access when the backend is ready.
- `lib/search.ts` contains the clearly labeled frontend search fallback.
- `lib/auth.ts`, `lib/db/schema.ts`, and `app/api/auth/[...all]/route.ts` configure Better Auth and its PostgreSQL adapter. `drizzle/0000_auth.sql` creates the required auth tables.
- `components/providers/demo-provider.tsx` bridges the authenticated session to the temporary local state in `lib/demo-storage.ts`. Replace local prompt, star, and report data with authenticated API calls; do not extend browser storage into a production data store.
- `components/` holds reusable UI and page compositions; `app/` contains route entry points.
- `components/ui/terrain-contour.tsx` owns the interactive home visual. `styles/` separates shell, discovery, browse, detail, workspace, and responsive rules.

See [backend-contract.md](docs/backend-contract.md) before wiring real data, payments, or publication. The source content never needs to be sent to the browser for a locked paid preview.
