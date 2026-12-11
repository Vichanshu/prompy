# Backend handoff contract

This document names the data and authorization boundaries expected by the Prompy frontend. Better Auth now provides account authentication and database-backed sessions; the prompt, star, report, and publication flows remain browser-local demos. Replace `lib/catalog.ts`, `lib/search.ts`, and the local state in `components/providers/demo-provider.tsx` behind typed server data access functions; keep presentational components focused on rendering.

## Authentication currently implemented

Better Auth is configured in `lib/auth.ts` with a PostgreSQL/Drizzle adapter and the schema in `lib/db/schema.ts`; apply `drizzle/0000_auth.sql` before serving auth requests. It supports Google OAuth when credentials are configured, email/password accounts with required email verification, password reset via Resend, seven-day database-backed sessions, and the admin plugin. New accounts receive the `member` role. Admins must be explicitly configured with `ADMIN_USER_IDS` or assigned the `admin` role server-side; never accept role changes from client input. The `/moderation` page checks the authenticated role server-side, but its local preview actions are not persistent moderation endpoints.

Authentication requires `DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, and a configured Resend sender (`RESEND_API_KEY`, `AUTH_EMAIL_FROM`) for verification and reset emails. Google sign-in additionally needs `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. Browser-local prompt content is not protected by the account session and should not contain confidential information.

## Resource model

- **User and creator profile:** private account identity, public display name, handle, avatar, bio, official team author flag. Public profiles expose only published public listings.
- **Prompt:** stable ID, owner ID, type (`prompt`, `skill`, `workflow`), hub, tags, language, compatible tools, visibility (`private` or `public`), access (`free` or `paid`), price in minor currency units, and publication status. Visibility, access, and status are independent.
- **Prompt revision:** immutable version number, full prompt text, usage notes, requirements, limitations, attribution, author and timestamps. Keep the example tied to its prompt revision. Publishing edits creates a new reviewed revision.
- **Example:** sample input or context, saved output, model/tool and date when known. Use synthetic or authorized source material.
- **Star:** unique `(user_id, prompt_id)`. Count visible stars from real records only; never treat a star as a review score or proof of testing.
- **Purchase and entitlement:** verified order/payment reference, buyer, prompt, purchased revision, price, currency, status, and timestamps. An entitlement grants access to the purchased revision even if the listing changes or is archived, subject to an explicit refund policy.
- **Report and review decision:** target, reason, details, actor, status, timestamps and an audit record. Distinguish official authorship from tested/reviewed status.

## Public and private responses

Use distinct response serializers at the server boundary:

1. Public free listing/detail: approved metadata and full prompt text for published free prompts.
2. Public paid listing/detail: approved metadata, preview, example, price, and revision identifier; **no full prompt text**. Exclude locked text from HTML, JSON, metadata, search indexes, exports, logs and caches.
3. Owner draft/private detail: full content only after checking the authenticated owner.
4. Purchased content: full text of the entitled revision only after checking the authenticated buyer and valid entitlement on every request.

Never trust a client supplied owner ID, creator ID, status, price, or entitlement. Build author attribution from the session. Check object authorization on read and mutation routes, including search and profile queries. Public counts exclude private prompts and drafts. Use server side validation and output encoding; render user content as text rather than HTML. Add rate limits and abuse controls for creation, reports, stars, checkout, and search.

## Suggested API surface

| Operation                                                          | Data returned or accepted                                            | Authorization                           |
| ------------------------------------------------------------------ | -------------------------------------------------------------------- | --------------------------------------- |
| `GET /hubs`, `GET /prompts`, `GET /prompts/:slug`                  | Published public metadata; detail serializer varies by access        | Public                                  |
| `GET /creators/:handle`                                            | Public profile and published public listings                         | Public                                  |
| `GET /search`                                                      | Ranked public metadata, approved previews, filters, pagination       | Public                                  |
| `GET /me`, `GET /me/prompts`, `GET /me/stars`, `GET /me/purchases` | Account scoped records                                               | Signed in owner                         |
| `POST/PATCH /me/prompts`, `POST /me/prompts/:id/submit`            | Validated draft and lifecycle transition                             | Signed in owner                         |
| `PUT/DELETE /me/stars/:promptId`                                   | Idempotent personal star state and real count                        | Signed in                               |
| `POST /reports`                                                    | Report receipt                                                       | Signed in or rate limited public policy |
| `POST /checkout`                                                   | Provider checkout session for server priced prompt revision          | Signed in                               |
| `POST /payment-webhook`                                            | Provider event verification, idempotent order update and entitlement | Verified provider signature only        |
| `GET /me/entitlements/:promptId/revisions/:revision`               | Full entitled revision                                               | Signed in entitled buyer                |
| `GET/PATCH /admin/submissions`, `GET/PATCH /admin/reports`         | Review queue, decisions, audit data                                  | Authorized staff role                   |

Use explicit server pagination and stable sorting. Treat failed and cancelled payments as no entitlement. Verify webhook signatures and deduplicate provider event IDs. Prevent duplicate purchases when policy allows one active entitlement per buyer/revision. The browser redirect alone must never grant access.

## Search and launch decisions

The current search is a metadata keyword match with curated intent hints. Replace it with semantic ranking plus ordinary keyword matching and filters, using a configured embedding/index service. Index only approved public metadata and previews for paid listings. Search private content only within the authenticated owner's library.

Before enabling paid sales, decide the provider, supported countries/currencies, seller onboarding, payout flow, platform fees, refunds, taxes, and update rights. Set the demo's fixed INR display from configuration once those choices are made. Before launch, complete authentication, role based authorization, a persistent database, moderation, privacy tests, payment webhook tests, and an application security audit. Keep the prototype `noindex` until public content and policies are ready.
