# Standing working rules

These apply to every change, by people and by Claude sessions. Where a rule came
from a specific conversation, `decisions.md` and `chat.md` give the date.

## Workflow

1. **Plan first for feature work.** For each issue, write a plan (with any open
   questions and a recommended answer for each) and wait for the owner's explicit
   approval before writing code. Docs-only changes do not need this step.
2. **Work in the owner's local folder** (`C:\Users\Sudhanshu\Desktop\Projects\Prompy`,
   app in `prompy/`) so the owner can review and run the change. Use a feature
   branch with a clean, readable name (for example `prompt-detail-page`). When
   another task already has uncommitted work in that folder, use a separate git
   worktree instead of touching its branch.
3. **One pull request per issue, or per group of closely related issues** (owner,
   2026-12-19: batch them so review limits cost less time), with a description that says what changed,
   how it was tested, and what is not done.
4. **Update `context/` in the same pull request, every time.** Whenever a change
   lands or is decided (a feature, a fix, a migration, a rule or preference, a
   deploy or config change, a roadmap status change), update the matching files
   in the same PR: `decisions.md` (decision log), `roadmap.md` (issue status),
   `architecture.md` (stack, data model, env var names, deploys), `rules.md` and
   `security.md` (rules and checklists), and `chat.md` (dated digest). The PR
   template has a checklist for this, and the PR description must say which
   files were updated, or why none needed it. Never put secrets, tokens,
   connection strings or personal emails in `context/`.
5. **Payment code stays behind the provider interface.** Gateway-specific code
   lives only in `lib/payments/providers/<name>/` (and its browser launcher);
   nothing else imports `cashfree-pg` or names a gateway (a unit test checks it).
   Access is granted only from a verified webhook or a server-side fetch from the
   provider, never from the browser.
6. **Fix review comments.** Read every CodeRabbit comment, fix the valid ones,
   and say which were skipped and why.

## Commits, pull requests and issues

- **No Claude attribution anywhere**: no `Co-Authored-By: Claude` trailers, no
  "Generated with Claude Code" lines, no "Requested by" or project-thread lines
  in commits, PR descriptions or issues.
- **Check the git author before committing.** Vercel blocks deployments of
  commits whose author is not on the Vercel team. Run `git config user.name` and
  `git config user.email` and make sure the author is a team member.

## Code

- Keep the existing visual style.
- **Colours come from `prompy/styles/theme.css` only.** Add a new colour there as
  a token with a light and a dark value, then use `var(--token)`; never write a
  hex, `rgb()` or `white` in another stylesheet or a component (a unit test
  fails on it). Text on a filled control uses an `on-*` token so it stays
  readable in both themes.
- Keep code modular and clean: small focused components and modules, split
  files early, no single large page file.
- Check what the repo already uses before adding a dependency.
- **No new test framework.** No Vitest or Jest. Tests use Node's built-in runner
  (`node:test`): `npm test` for unit tests, `npm run test:db` for database tests.
- Before handing over: `npm run typecheck`, `npm test`, `npm run build`, and
  `npm run test:db` / `npm run db:drift` when the database is involved.
- Next.js in this repo is a newer major version with breaking changes. Read the
  guide in `prompy/node_modules/next/dist/docs/` before writing Next.js code (see
  `prompy/AGENTS.md`).

## Data and honesty

- **No fake data or payments.** Never invent stars, purchases, reviews, test
  results or creator activity. Seeded samples are marked `is_seed` and labelled
  "Sample", and are hidden in production unless `SHOW_SAMPLE_CONTENT` is set.
  No fake checkout or submit button; say the feature is not available yet.
- **Semantic search must be honest.** If the embedding service is not
  configured, say what is missing and label the keyword fallback.
- **Search indexes public text only.** Embeddings and search rows come only from
  a published revision's public fields (paid prompts add only their public
  preview). Never embed prompt bodies, drafts or private prompts, never store
  query text, and never show users which model embedded or answered.
- **Embeddings stay on free tiers** unless the owner decides otherwise.

## Security (summary; full list in `security.md`)

- The paid-prompt lock is enforced on the server.
- Private prompts and drafts are authorized on the backend for their owner only.
- Only the pages in `lib/auth/public-pages.ts` are open without sign-in; every other
  route requires it. Visitors read at most the first half of a free prompt (cut on the
  server), never a paid one.

## Database

- Every schema change is a **new migration**; never edit an applied one.
- Test it on a **Neon test branch** first (`npm run test:db`, `npm run db:drift`
  empty), then apply to production **only after the owner approves**.
- Rules Prisma cannot express (CHECKs, triggers) go in the migration SQL and are
  documented in `prompy/prisma/README.md`.

## Admin website

- Admin and moderation tools are a **separate website** with its own login that
  writes to the same Neon database through its own limited Postgres role. This
  app has no admin screens. Schema changes still come only from this repo's
  migrations. See `prompy/docs/taxonomy-admin.md` and
  [admin-website-plan.md](admin-website-plan.md).
- The admin website lives in `prompy_admin/` and follows the same code rules
  (modular files, `node:test`, no new test framework). Run `npm run typecheck`,
  `npm test` and `npm run build` there too. Never use inline `style`
  attributes (the CSP blocks them). Previews and local runs use a Neon test
  branch, never the production database.

## Wallet and money (decided 2026-12-19)

- Money added by a user is never withdrawable; only sales earnings are.
- Withdrawals are paid by staff by hand. Do not add a gateway split or payout
  product without the owner asking.
- Payout details (bank, UPI, PAN) are encrypted, masked, and never in logs,
  URLs, the ledger or `context/`.
- No real money until the legal and gateway approvals in issue #91.

## Secrets

- Never commit or paste secrets, tokens or connection strings. Refer to
  environment variables by name. Server-only keys never get a `NEXT_PUBLIC_`
  prefix.
