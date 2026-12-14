# Roadmap

Issues #1 to #20 on https://github.com/Vichanshu/prompy/issues. Status checked
against GitHub on 2026-12-13.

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
| 7 | Implement user and creator profiles | P1 | Full stack | In review | #29 (migration not yet on production) |

## Phase 2: User features and discovery

| # | Issue | Priority | Area | Status | PR |
| --- | --- | --- | --- | --- | --- |
| 8 | Implement private prompt library | P1 | Full stack, Security | In progress (local branch `private-prompt-library`) | none yet |
| 9 | Implement hybrid semantic search | P1 | Backend, AI | In review (branch `hybrid-search`; migration on a Neon test branch only, not on production) | see branch |
| 10 | Implement starring and starred prompts | P1 | Full stack | Not started | |
| 11 | Implement prompt publishing workflow | P1 | Full stack | Not started | |
| 12 | Implement user dashboard | P1 | Frontend, Backend | Not started | |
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

- Stars, reports and the library page still use browser-local demo data until
  issues #8 and #10 land.
- Creator, collection and checkout pages still partly read `lib/catalog.ts`
  (profiles move to the DB in PR #29).
- Search is keyword-only and labelled so until issue #9 merges and the Cloudflare keys are set.
- No purchases or payments yet (issues #14, #15).
