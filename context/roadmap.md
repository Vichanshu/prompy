# Roadmap

Issues #1 to #20 on https://github.com/Vichanshu/prompy/issues. Status checked
against GitHub on 2026-12-13, after PRs #29, #30 and #31 merged.

**Done** = PR merged and issue closed. **In review** = PR open.
**In progress** = being built, no PR yet. **Not started** = no work yet.

## Phase 1: Core development

| # | Issue | Priority | Area | Status | PR |
| --- | --- | --- | --- | --- | --- |
| 1 | Implement Better Auth authentication | P0 | Backend, Security | Done | #24 (replaced #23; #21 closed unmerged) |
| 2 | Design database schema and models | P0 | Backend, Database | Done | #22 |
| 3 | Implement prompt discovery and browsing | P0 | Frontend, Backend | Done | #25 |
| 4 | Implement prompt details page | P0 | Frontend | Done | #27 |
| 5 | Implement prompt creation and editing | P0 | Full stack | Done | #26 |
| 6 | Implement categories, hubs and tags | P1 | Full stack | Done | #28 |
| 7 | Implement user and creator profiles | P1 | Full stack | Done | #29 |

## Phase 2: User features and discovery

| # | Issue | Priority | Area | Status | PR |
| --- | --- | --- | --- | --- | --- |
| 8 | Implement private prompt library | P1 | Full stack, Security | Done | #31 |
| 9 | Implement hybrid semantic search | P1 | Backend, AI | Done (PR #33 merged; migrations applied to production 2026-12-14) | #33 |
| 10 | Implement starring and starred prompts | P1 | Full stack | Done (code merged; migrations `20261214020000_search_review_fixes` and `20261214030000_star_rules` not yet applied to production, awaiting approval) | #36 |
| 11 | Implement prompt publishing workflow | P1 | Full stack | Not started | |
| 12 | Implement user dashboard | P1 | Frontend, Backend | Done (`/dashboard`; Starred goes live with #10, Purchases waits on #15) | #35 |
| 13 | Implement responsive design and accessibility | P1 | Frontend | Not started | |

## Phase 3: Marketplace, administration and security

| # | Issue | Area | Status |
| --- | --- | --- | --- |
| 14 | Implement paid prompt access control | Backend, Security | Not started (server-side lock already in place from #27; purchases do not exist yet) |
| 15 | Implement payment gateway integration | Backend, Payments | Not started (provider not chosen) |
| 16 | Implement admin dashboard and moderation | Full stack | Not started here; planned as a separate website |
| 17 | Implement prompt reporting system | Full stack | Not started |
| 18 | Implement reviewed and tested prompt labels | Full stack | Not started |
| 19 | Implement SEO and social sharing | Frontend, SEO | Not started |
| 20 | Set up CI/CD, testing and security checks | DevOps, Testing | Not started (only the deploy workflow exists) |

## Known gaps on `main`

- Reports still use browser-local demo data until issue #17 lands. Stars are
  real (issue #10); the dashboard's Purchases section reads only the database
  and says it is not connected yet.
- Production has not had `20261214020000_search_review_fixes` and
  `20261214030000_star_rules` applied. Until then the star rules are enforced by
  the app only (no `star_guard` database wall) and star counts use the old
  per-row trigger.
- Creator, collection and checkout pages still partly read `lib/catalog.ts`
  (profiles move to the DB in PR #29).
- Search is keyword-only and labelled so until issue #9 merges and the Cloudflare keys are set.
- No purchases or payments yet (issues #14, #15).
