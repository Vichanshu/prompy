# Architecture

Snapshot of `main` at `d90bf50` (2026-12-13, PR #28 merged). Open PRs are noted
where they change this picture.

## Stack

| Layer | Choice |
| --- | --- |
| Framework | Next.js 16 (App Router), React 19, TypeScript 5 |
| Styling | Tailwind CSS 3 plus route-specific CSS in `prompy/styles/` |
| Database | PostgreSQL on Neon, with pgvector for search embeddings |
| ORM | Prisma 7 with `@prisma/adapter-pg`; client generated to `lib/generated/prisma` |
| Auth | Better Auth 1.7 with the Prisma adapter and admin plugin (roles, bans) |
| Email | Better Auth Infra, or Resend, or dev console fallback |
| Avatars (PR #29) | DiceBear Voxel Art generated server-side; photo uploads to Cloudinary |
| Tests | Node's built-in runner (`node:test`), no Vitest/Jest |
| Hosting | Vercel, deployed by a GitHub Actions workflow |

## Repository layout

```
/                         repo root
├─ .github/workflows/     deploy.yml (build + prebuilt deploy to Vercel)
├─ context/               this folder
├─ blue_website_trial/    old "Atelier AI" prototype, kept for reference only (retired)
└─ prompy/                the app
   ├─ app/                routes (pages and app/api/* route handlers)
   ├─ components/         UI, grouped by feature (browse, create, prompt-detail, auth, ui ...)
   ├─ lib/
   │  ├─ auth/            Better Auth server/client, roles, session helpers, redirects
   │  ├─ server/          server-only data access: discovery, drafts, prompt-detail, profiles,
   │  │                   api (withAuth), read-json, http-error, email, env
   │  ├─ discovery/       pure listing/query helpers
   │  ├─ drafts/          shared validation, limits, text helpers, client
   │  ├─ prompt-detail/   access rules, serializer, output kinds (pure, unit tested)
   │  ├─ dashboard/       dashboard sections, links, feature flags (pure, unit tested)
   │  ├─ library/         owner list scopes, stages, cursors, readiness (pure)
   │  ├─ catalog.ts       legacy sample catalog (still used by a few pages; seed source)
   │  └─ db.ts            lazy server-only Prisma client
   ├─ prisma/             schema.prisma, migrations/, README.md
   ├─ scripts/            seed.mjs, set-role.mjs
   ├─ tests/              unit/, integration/ (real DB), support/ (loader hooks)
   ├─ docs/               authentication, backend-contract, taxonomy-admin
   └─ proxy.ts            site-wide sign-in gate
```

## Data model overview

26 tables at first (PR #22), extended by later migrations. Details and every
SQL rule are in `prompy/prisma/README.md`.

| Area | Tables |
| --- | --- |
| Better Auth | `user`, `session`, `account`, `verification`, `rate_limit` |
| Identity | `profile` (public creator profile; `is_official` for the Prompy team) |
| Taxonomy | `hub`, `tag`, `revision_tag` |
| Content | `prompt` (listing, owner, lifecycle, price), `prompt_revision` (immutable snapshot), `prompt_revision_body` (locked text), `prompt_variant`, `prompt_variant_body`, `example` |
| Library | `star`, `collection`, `collection_item` |
| Commerce | `purchase_order`, `payment`, `refund`, `entitlement`, `payment_webhook_event` |
| Trust | `review_decision`, `revision_test`, `report`, `audit_log` |
| Search and jobs | `search_document` (tsvector, public text only), `search_embedding` (pgvector, one row per prompt and model, partial HNSW per model), `search_query_embedding` (hashed query cache), `search_embed_event` (embedding log), `api_rate_limit`, `job_outbox`; admin views `search_index_status`, `search_embedding_jobs`, `search_embedding_log` |

Key design points:

- Locked text lives in separate body tables, so listing, search and profile
  queries cannot select it by accident.
- `prompt` (listing) is separate from `prompt_revision` (reviewed content); a
  submitted revision and its body, examples and tags are frozen by triggers.
- Visibility, publication status and free/paid are three independent fields with
  CHECKs blocking impossible combinations.
- `star_count` is kept by per-statement triggers from real star rows, and
  `star_guard` allows stars only on publicly listed prompts of creators who are
  not banned; `audit_log` and
  `review_decision` are append-only; hub and tag slugs never change.
- Deleting a user leaves their prompts with a null owner.

Migrations on `main`:

| Migration | From |
| --- | --- |
| `20261212000000_init`, `20261212000100_fix_paid_price_check` | PR #22 |
| `20261212010000_better_auth_rate_limit` | PR #24 |
| `20261213000000_prompt_variants_and_outputs`, `20261213010000_lock_variant_parents` | PR #27 |
| `20261213020000_taxonomy_rules` | PR #28 |
| `20261213030000_profiles_avatars_follows`, `20261213040000_follow_count_lock_order` | PR #29 (merged; both applied to production, the second on 2026-12-14 together with the search migrations) |
| `20261214000000_hybrid_search` | Issue #9, PR #33 (applied to production 2026-12-14) |
| `20261214010000_search_admin` | Issue #9 admin tools: embedding log, jobs view, re-index functions (applied to production 2026-12-14) |
| `20261214020000_search_review_fixes` | PR #33 review: `pg_temp` last in SECURITY DEFINER search functions, hub row lock in `prompy_search_refresh` (test branch; production awaits approval) |
| `20261214030000_star_rules` | Issue #10: `star_guard` trigger, deadlock-safe per-statement star counts, star rows immutable (Neon test branch `starred-prompts`; production awaits approval and must come after `20261214020000`) |

## Authentication and access

- Better Auth endpoints at `/api/auth/*`. Email and password (verification
  required), Google and GitHub (each enabled only when its keys are set), password
  reset, database sessions (7 days, refreshed daily, no cookie cache), rate limits
  stored in the DB.
- Roles in `user.role`: `user`, `reviewer`, `admin`. `/moderation` is a 404 for
  everyone else. Better Auth's admin endpoints are not served here.
- `proxy.ts`: only `/` and `/auth*` are public. Other pages redirect to
  `/auth?next=...`; unverified accounts go to `/auth/verify-email`. Prompy API
  routes return 401 and re-check the session.
- Owner APIs under `/api/me/*` use `withAuth`. Paid access is decided in
  `lib/prompt-detail/access.ts`.
- Owner dashboard (issue #12): `/dashboard` (overview) and
  `/dashboard/<private|drafts|published|starred|purchases>`, served by
  `lib/server/dashboard.ts` and `lib/server/library.ts` for the session user
  only. `/library` redirects there. Creator pages (`/creator/<handle>`) show
  visitors public data only; owner-only tabs are refused on the server, and the
  owner can preview the visitor view with `?view=visitor`.

Full detail: `prompy/docs/authentication.md` and `prompy/docs/backend-contract.md`.

## Search (issue #9, branch `hybrid-search`)

Hybrid search: a Postgres full-text leg and a pgvector leg, both filtered in SQL,
merged with weighted Reciprocal Rank Fusion (k 60, 100 candidates per leg, 200
results max). Embeddings: Qwen3-Embedding-0.6B on Cloudflare Workers AI's free
plan, with bge-m3 as a complete second index used when Qwen3 fails; both 1024
dimensions. The database keeps `search_document` in sync by triggers and queues
embedding jobs; jobs run after searches, from a daily Vercel Cron route and from
`npm run search:index`. Users never see model names; the admin website reads the
`search_index_status` view, the job queue from `search_embedding_jobs` and the full
embedding log from `search_embedding_log`, and queues work with
`prompy_search_admin_reindex` / `prompy_search_admin_retry_failed`. Details:
`prompy/docs/search.md`.

Browse pages submit search and filters with `next/form` (client-side
navigation, still a plain GET form without JavaScript). The results column is
its own Suspense boundary keyed by the query, so a new search shows a results
skeleton and re-renders only that column; the header, heading and sidebar stay.

## Starring (issue #10, branch `starred-prompts`)

- `PUT` / `DELETE /api/me/stars/<promptId>` (`app/api/me/stars/[promptId]/route.ts`)
  through `withAuth`; logic in `lib/server/stars.ts`; pure button state and
  messages in `lib/stars/state.ts`; the button is `components/star-button.tsx`
  (on every prompt card and the details page).
- Per-person limit through the shared fixed-window counter in
  `lib/server/rate-limit.ts` (moved out of search; search keeps its embedding
  budget in `lib/server/search/rate-limit.ts`).
- The public-listing rule (`publicPromptWhere`, `isPubliclyListed`, the search
  SQL) also hides prompts of actively banned creators.
- Lists mark the viewer's stars with one query per page (`withViewerStars`).
- Collections (`/collections/<slug>`) read their sample prompts from the
  database instead of the code catalog.

## Admin website (separate)

Admin and moderation tools are a separate website with its own login. It writes
to the same Neon database through a limited Postgres role (grants listed in
`prompy/docs/taxonomy-admin.md`) and writes an `audit_log` row with each change.
This app reads hubs and tags on every request, so admin changes show on the next
page load. Schema changes come only from this repo.

## Deploys

- `.github/workflows/deploy.yml` runs on every push to any branch. It installs
  the Vercel CLI, runs `vercel pull`, `vercel build` and `vercel deploy --prebuilt`.
  Pushes to `main` deploy to production; other branches deploy previews.
- Because deployments are **prebuilt**, Vercel's **Redeploy** button does not work
  for them (it would reuse the old build and env). After changing an env var,
  re-run the workflow in GitHub Actions or push a commit.
- Vercel blocks deploys of commits whose author is not on the Vercel team, so
  check the git author before committing.
- Production domain: `https://www.prompy.tech`. Vercel redirects the apex to
  `www`, so `BETTER_AUTH_URL` must be the `www` origin and OAuth redirect URIs
  must be registered for `www` (for Google:
  `https://www.prompy.tech/api/auth/callback/google`). Source: project chat on
  2026-12-13; the domain itself is not in the repo.
- Vercel and Neon regions: **(unverified)**. Keeping them in the same region was
  recommended for speed on 2026-12-13.

## Environment variables (names only)

Set in `prompy/.env.local` locally and in Vercel (Production and Preview).
Template: `prompy/.env.example`.

| Name | Purpose |
| --- | --- |
| `DATABASE_URL` | Neon pooled connection (runtime) |
| `DIRECT_URL` | Optional direct connection for migrations (derived from `DATABASE_URL` if unset) |
| `BETTER_AUTH_SECRET` | Session signing secret, different per environment |
| `BETTER_AUTH_URL` | Public origin of the app (production: the `www` origin) |
| `BETTER_AUTH_TRUSTED_ORIGINS` | Optional extra allowed origins |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google sign-in |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | GitHub sign-in (one callback per GitHub app, so separate apps for local and production) |
| `BETTER_AUTH_API_KEY` | Better Auth Infra email templates and dashboard |
| `RESEND_API_KEY`, `EMAIL_FROM` | Alternative email delivery |
| `AUTH_RATE_LIMIT` | Set to `off` only for local load testing |
| `SHOW_SAMPLE_CONTENT` | Show seeded samples (default on in dev, off in production) |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Avatar uploads (PR #29); never `NEXT_PUBLIC_` |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_AI_TOKEN` | Workers AI embeddings for hybrid search (issue #9, free plan); without both, search is keyword-only and says so |
| `SEARCH_SEMANTIC` | Optional; `off` forces keyword-only search |
| `CRON_SECRET` | Secret Vercel Cron sends to `/api/internal/search-index` (daily, `prompy/vercel.json`) |
| `SEARCH_ADMIN_SECRET` | Secret the admin website's server sends (POST) to the same route to run queued embeddings now; optional |
| `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` | GitHub Actions secrets for the deploy workflow |

Vercel also provides `VERCEL_URL` / `VERCEL_BRANCH_URL`, which previews use as
their auth origin.

## Common commands (run in `prompy/`)

| Command | What it does |
| --- | --- |
| `npm run dev` | Local dev server on port 3000 |
| `npm run typecheck`, `npm run build` | Type check, production build |
| `npm test` / `npm run test:db` | Unit tests / database integration tests |
| `npm run db:migrate:create -- --name <x>` | Write a migration without applying |
| `npm run db:migrate:deploy` | Apply migrations |
| `npm run db:drift` | Should print an empty migration |
| `npm run db:seed` | Seed hubs (`-- --samples --owner=<email>` for samples, `--remove-samples` to remove) |
| `npm run auth:set-role -- <email> admin` | Grant a role |

On the owner's Windows machine Node is installed with fnm and may not be on PATH
in non-interactive shells.
