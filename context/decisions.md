# Decision log

Newest last. Each entry: date, decision, reason, and where it is recorded.

| Date | Decision | Reason | Source |
| --- | --- | --- | --- |
| 2026-12-11 | Keep the Prompy codebase; retire the old blue prototype (`blue_website_trial`, "Atelier AI"), borrowing only ideas (sort options, search suggestions, publish wizard) | Prompy already met the brief (server-side paid lock, private library, honest checkout); the blue site shipped paid text to the browser and invented ratings | Project chat |
| 2026-12-11 | Roadmap of 20 GitHub issues in three phases (#1 to #20) with phase, priority and area labels | Owner's roadmap | GitHub issues |
| 2026-12-11 | Data model: 26 Postgres tables; locked text in separate body tables; listing separate from immutable revisions; visibility, status and price independent; entitlement covers later updates; reports need sign-in; deleted owner leaves prompts with null owner | Prevent leaks of paid text; let edits not take live prompts down; block impossible states in the DB | PR #22 |
| 2026-12-11 | Prisma 7 ORM on Neon PostgreSQL | Owner's request | PR #22 |
| 2026-12-11 | Admin and moderation removed from this app; role and ban columns kept | Administration will be a separate site sharing the users table | Project chat, `docs/authentication.md` |
| 2026-12-12 | Better Auth for sign-in: email/password with verification, Google, GitHub, DB sessions, roles, DB-stored rate limits | Issue #1 | PR #24 (replaced PR #23) |
| 2026-12-12 | Every route except the landing page and `/auth` requires sign-in; "continue browsing publicly" removed | Owner's request (overrides the original spec's public browsing) | PR #24, project chat |
| 2026-12-12 | No Vitest; Node's built-in test runner only | Owner's preference; avoid new dependencies | PR #25 |
| 2026-12-12 | Keep code modular; split large files | Owner's preference after a large browse page | PR #25 |
| 2026-12-12 | No Claude attribution lines in commits or PRs | Owner's request; lines removed from PR #25 | Project chat |
| 2026-12-12 | Plan first, wait for approval, then code; work in the local folder | Owner's workflow | Project chat |
| 2026-12-12 | Discovery reads the DB with keyset pagination; newest and most-starred sorts; seeded samples labelled and hidden in production unless `SHOW_SAMPLE_CONTENT` | Issue #3; no fake data | PR #25 |
| 2026-12-12 | Check the git author before committing | Vercel blocked a deploy whose commit author was not on the Vercel team | Project chat |
| 2026-12-12 | Swap blue engraved images for black ones on landing and home | Matches the dark theme | Commit on `main` |
| 2026-12-13 | Prompt editor saves private drafts in the DB with autosave; no fake submit button (submission is issue #11) | Issue #5; no fake features | PR #26 |
| 2026-12-13 | Details page: access decided on the server before any body is read; model variants with a "best model"; outputs by kind (text, code, image, website); no fake checkout | Issue #4; server-side paywall | PR #27 |
| 2026-12-13 | DB changes go in a new migration, tested on a Neon test branch, applied to production only after approval | Safe migrations; applied migrations are never edited | PRs #27 and #28 |
| 2026-12-13 | Production origin is `https://www.prompy.tech`; `BETTER_AUTH_URL` and OAuth redirect URIs use `www` | Vercel redirects apex to `www`, which caused sign-out 403 and Google `redirect_uri_mismatch` | Project chat |
| 2026-12-13 | After env changes, redeploy by re-running the GitHub workflow or pushing a commit, not Vercel's Redeploy | Deploys are prebuilt | Project chat |
| 2026-12-13 | Caching approach: cache public DB reads with tags and revalidate on change, rather than page caching | All pages are behind sign-in, so page caching helps little. Advice only; **not implemented** | Project chat |
| 2026-12-13 | Hubs and tags are managed only by the separate admin website, which writes to the same DB with its own login and a limited Postgres role; the DB enforces taxonomy rules; slugs never change | Two sites must agree on rules; slugs are public URLs | PR #28, `docs/taxonomy-admin.md` |
| 2026-12-13 | Profiles at `/creator/<username>` with DiceBear Voxel Art avatars, Cloudinary photo uploads, a small follow system, username cooldown | Issue #7 | PR #29 |
| 2026-12-13 | Private prompt library (issue #8) in progress; the plan recommends a "Mark ready to publish" step hidden from everyone, since review belongs to issue #11 | Keep publishing workflow in one issue | PR #31 |
| 2026-12-13 | Updating `context/` is a standing task on every PR: same PR as the change, PR template checklist, root `CLAUDE.md` pointer | Owner asked that the context be updated every time anything changes | This PR |
| 2026-12-14 | Hybrid search uses weighted Reciprocal Rank Fusion (k 60, equal weights, 100 candidates per leg, 200 results max) of Postgres full-text and pgvector, with filters inside both legs | Default hybrid method in production engines; ranks avoid mixing incomparable scores | Issue #9 plan |
| 2026-12-14 | Embeddings must be free: Qwen3-Embedding-0.6B on Cloudflare Workers AI's free plan, bge-m3 as fallback, each prompt embedded with both into its own index; a daily budget keeps usage inside the free allowance | Owner ruled out paid models; Qwen3 scores higher than bge-m3 at the same cost | Issue #9 thread |
| 2026-12-14 | Users never see which model embedded a prompt or answered a search; the admin website sees it through the `search_index_status` view | Owner's request | Issue #9 thread |
| 2026-12-14 | Only public listing text is embedded (title, summary, intended use, hub, tags, AI tools, best model; paid prompts add only their public preview), never prompt bodies or drafts; query text is never stored | Paid lock and privacy | Issue #9 plan |
| 2026-12-14 | The admin website can see every embedding job and a 90-day log of every attempt, and can queue, force and retry embedding through database functions and run jobs now through a POST with its own secret | Owner asked for full embedding visibility and control in the admin panel; the admin site stays a separate website on the same database | Issue #9 thread |
| 2026-12-14 | Search refresh locks the hub row but not the prompt row; the indexer instead re-checks that a prompt is still public and published before embedding | Locking prompts from hub and tag renames would deadlock against owners' edits, which hold the prompt FOR UPDATE | PR 33 review |
| 2026-12-14 | Search and filter submissions use client-side navigation (`next/form`) and re-render only the results column | Owner found the full page reload on every search jarring | Issue #9 thread |
| 2026-12-14 | `/dashboard` is the one owner-only place for Private, Drafts, Published, Starred and Purchases; the library moved into it and old `/library` links redirect; sign-in now lands on `/dashboard` | Issue #12 asks for a central dashboard; one place instead of library plus profile tabs | Issue #12 plan |
| 2026-12-14 | Every own prompt sits in exactly one dashboard list by status: Private (private draft), Drafts (ready, in review, changes requested, not approved), Published (published, archived) | Before, items in review, sent back, rejected or archived were invisible in the library | Issue #12 plan |
| 2026-12-14 | The dashboard URL never names a user: it always reads the session user | Nothing to tamper with, so no way to open someone else's dashboard | Issue #12 plan |
| 2026-12-14 | Owners can preview their creator page as a visitor (`?view=visitor`); the parameter can only remove owner powers and does nothing for anyone else | Owner asked that visitors never see edit controls or private data, and wanted it checkable | Issue #12 thread |
| 2026-12-14 | Starred and Purchases show an honest "not connected yet" notice until issues #10 and #15 (`FEATURE_LIVE` in `lib/dashboard/sections.ts`) | No fake data rule | Issue #12 plan |
| 2026-12-14 | Creators may star their own prompts | Owner's answer to the issue #10 plan | Issue #10 thread |
| 2026-12-14 | Old browser-only demo stars are deleted, not imported | They were demo data, not real stars | Issue #10 thread |
| 2026-12-14 | Star changes are limited to 60 per person per minute, through the shared `api_rate_limit` counter | Abuse control; each change moves a count by at most one | Issue #10 thread |
| 2026-12-14 | Sample prompts can be starred where they are shown, and all belong to one official "Prompy Samples" profile created by the seed script | Owner wants samples starrable and linked to a profile; no profiles for fictional people | Issue #10 thread |
| 2026-12-14 | A banned creator's prompts are unlisted everywhere (listings, search, details, Starred, totals) and cannot be starred until the ban ends; nothing is deleted | Owner's rule for bans | Issue #10 thread |
| 2026-12-14 | Starred items show in the dashboard Starred section and the owner-only profile Starred tab, one shared query | Owner's answer to the issue #10 plan | Issue #10 thread |
| 2026-12-14 | Only star counts are public; who starred a prompt is never shown | Privacy | Issue #10 thread |
| 2026-12-14 | Star rules are enforced twice: by the API and by the `star_guard` trigger; counts are kept per statement with prompt rows locked in id order | Second wall for the admin website; avoids a deadlock found while planning | Issue #10 plan |
| 2026-12-14 | Publishing statuses: Draft, Submitted, Published, Changes requested, Rejected, Archived; visibility, price and status stay separate columns | Issue #11 | Issue #11 plan |
| 2026-12-14 | A rejection is final; the owner can only delete the prompt (a rejected update leaves the live version up) | Owner approved the issue #11 plan | Issue #11 plan |
| 2026-12-14 | Updates to a live prompt are a new version reviewed like a new prompt; the live version stays up until approval; a price or free/paid change waits for approval too (held on the version) | Owner approved the issue #11 plan | Issue #11 plan |
| 2026-12-14 | Only a user with the `admin` role, not banned and not the prompt's owner, can decide a review; decisions happen only through database functions the admin website calls | Owner approved the issue #11 plan | Issue #11 plan |
| 2026-12-14 | Owners archive and restore their own prompts without review; a staff takedown can only be reversed by staff | Owner approved the issue #11 plan | Issue #11 plan |
| 2026-12-14 | When an owner unlists (archives) a paid prompt, people who bought it keep reading its approved version; everyone else gets not found. Staff takedowns are not covered | Owner's rule, agreed with the team | PR #38 review |
| 2026-12-14 | Review notifications are in-app only (the reviewer's note on the dashboard and in the editor); no email | Owner approved the issue #11 plan | Issue #11 plan |
| 2026-12-14 | Submission limits: 20 submissions a day and 10 waiting at once, per person | Owner approved the issue #11 plan | Issue #11 plan |
| 2026-12-14 | Paid prompts need a public preview (up to 1,000 characters) before they can be submitted; the editor has a field for it | Owner approved the issue #11 plan | Issue #11 plan |
| 2026-12-14 | The dashboard Starred section is live (`FEATURE_LIVE.starring` true); it lists starred items that are still publicly listed, and refreshes after you unstar | Issue #10 replaces the "not connected yet" notice from issue #12 | PR #36 |
| 2026-12-14 | The admin panel is planned as the separate app `prompy_admin/` (next to `prompy/`) and split into tracking issue #39 with sub-issues #40 to #58; the plan and its security model (invite-only staff sign-in with mandatory TOTP, the app's roles, least-privilege DB role, writes only through audited database functions) wait for the owner's approval | Owner asked for a complete, secure admin panel plan with all issues created | `context/admin-website-plan.md`, issue #39 |
| 2026-12-14 | The admin website uses Prompy's three roles from `user.role`: `user` (no access), `reviewer` (reviews prompts, takedowns, reports, test records) and `admin` (everything). Reviewers, not only admins, can approve, request changes and reject; this replaces the issue #11 rule that reviewers are `admin` users and needs a migration (issue #47) | Owner's instruction | Admin plan thread, issue #39 |
