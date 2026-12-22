# Backend handoff contract

This document names the data and authorization boundaries expected by the Prompy frontend. The current browser local flows are demos. Browse pages (`/explore`, `/hubs`, `/tags`, `/skills`, `/workflows` and the home page) now read the database through `lib/server/discovery.ts`, and the prompt details page (`/prompt/:slug`, `GET /api/prompts/:slug`) reads it through `lib/server/prompt-detail.ts`. The backend should still replace the rest of `lib/catalog.ts` and `components/providers/demo-provider.tsx` behind typed server data access functions; keep presentational components focused on rendering. Hubs and tags are managed from a separate admin website that writes to the database directly; the rules it must follow are in `docs/taxonomy-admin.md`.

## Resource model

- **User and creator profile:** private account identity, public display name, handle, avatar, bio, official team author flag. Public profiles expose only published public listings.
- **Prompt:** stable ID, owner ID, type (`prompt`, `skill`, `workflow`), hub, tags, language, compatible tools, visibility (`private` or `public`), access (`free` or `paid`), price in minor currency units, and publication status. Visibility, access, and status are independent.
- **Prompt revision:** immutable version number, full prompt text, usage notes, requirements, limitations, attribution, author and timestamps. Keep the example tied to its prompt revision. Publishing edits creates a new reviewed revision.
- **Model variant:** an extra version of the prompt written for another AI model (`prompt_variant`, text in `prompt_variant_body`). The revision's `best_model` names the model the main text works best with. Variant text is locked exactly like the main text.
- **Example:** sample input or context, saved output, model/tool and date when known, the variant it demonstrates, an output kind (`text`, `code`, `image`, `website`; inferred when empty), an https output image and an https link for "Visit output". Use synthetic or authorized source material.
- **Star:** unique `(user_id, prompt_id)`. Count visible stars from real records only; never treat a star as a review score or proof of testing.
- **Purchase and entitlement:** verified order/payment reference, buyer, prompt, purchased revision, price, currency, status, and timestamps. An entitlement grants access to the prompt, including later approved updates, even if its owner archives it (not after a staff takedown). There are no refunds; an entitlement is revoked only for a chargeback, fraud or a staff decision.
- **Report and review decision:** target, reason, details, actor, status, timestamps and an audit record. Distinguish official authorship from tested/reviewed status.

## Public and private responses

Use distinct response serializers at the server boundary:

1. Public free listing/detail: approved metadata and full prompt text for published free prompts.
2. Public paid listing/detail: approved metadata, preview, example, price, and revision identifier; **no full prompt text**. Exclude locked text from HTML, JSON, metadata, search indexes, exports, logs and caches.
3. Owner draft/private detail: full content only after checking the authenticated owner.
4. Purchased content: full text of the entitled revision only after checking the authenticated buyer and valid entitlement on every request.

All reader access goes through `lib/server/prompt-access.ts` (`decidePromptAccess`, `hasActiveEntitlement`, `activeEntitlementPromptIds`, `readPromptText`), which applies the pure rules in `lib/prompt-detail/access.ts`; `readPromptText` takes only an unlocked decision. Grants and revocations go through `lib/server/entitlements.ts` (`grantEntitlementForPaidOrder`, `revokeEntitlementForOrder`), called only by the payment webhook (issue 15) inside its own transaction; no route grants access. Prompy does not issue refunds: an entitlement is revoked only for a chargeback, fraud or a staff decision. The details page decides access before any body is read: free prompts, the owner, or an active entitlement unlock the text (purchases include later updates). For a locked prompt the body tables are not queried at all, and the locked response type has no text field; the page blurs fixed filler lines, not the prompt. Private, draft and archived prompts return 404 to everyone but their owner.

Never trust a client supplied owner ID, creator ID, status, price, or entitlement. Build author attribution from the session. Check object authorization on read and mutation routes, including search and profile queries. Public counts exclude private prompts and drafts. Use server side validation and output encoding; render user content as text rather than HTML. Add rate limits and abuse controls for creation, reports, stars, checkout, and search.

## Suggested API surface

| Operation                                                          | Data returned or accepted                                            | Authorization                           |
| ------------------------------------------------------------------ | -------------------------------------------------------------------- | --------------------------------------- |
| `GET /hubs`, `GET /prompts`, `GET /prompts/:slug`                  | Published public metadata; detail serializer varies by access        | Public                                  |
| `GET /creators/:handle`                                            | Public profile and published public listings                         | Public                                  |
| `GET /search`                                                      | Ranked public metadata, approved previews, filters, pagination       | Public                                  |
| `GET /me`, `GET /me/prompts`, `GET /me/stars`, `GET /me/purchases` | Account scoped records                                               | Signed in owner                         |
| `POST/PATCH /me/prompts`, `POST /me/prompts/:id/submit`            | Validated draft and lifecycle transition                             | Signed in owner                         |
| `PUT /me/stars/:promptId`                                          | Star; idempotent. `{ starred, starCount }`. 404 for unknown, malformed and non-public ids alike. 60 star changes a minute per person, then 429 | Signed in, verified, trusted origin     |
| `DELETE /me/stars/:promptId`                                       | Remove your own star; idempotent. Always `200 { starred: false, starCount }` for a well-formed id (count null when the prompt is not publicly listed or does not exist), so it reveals nothing; 404 only for a malformed id. Shares the 60 a minute limit | Signed in, verified, trusted origin     |
| `POST /api/me/reports`                                             | File an open report `{ promptId, revisionId, reason, details }` (10–2,000 code points); returns `201 { id, status: "open", createdAt }`. 404 for unknown/non-reportable, 403 for own prompt, 409 for duplicate open report, 412 for stale revision, 429 after 10/24h per user or 2/24h per prompt | Signed in, verified, trusted origin     |
| `POST /checkout`                                                   | Provider checkout session for server priced prompt revision          | Signed in                               |
| `POST /payment-webhook`                                            | Provider event verification, idempotent order update and entitlement | Verified provider signature only        |
| `GET /me/entitlements/:promptId/revisions/:revision`               | Full entitled revision                                               | Signed in entitled buyer                |
| `GET/PATCH /admin/submissions`, `GET/PATCH /admin/reports`         | Review queue, decisions, audit data                                  | Authorized staff role                   |

Use explicit server pagination and stable sorting. Treat failed and cancelled payments as no entitlement. Verify webhook signatures and deduplicate provider event IDs. Prevent duplicate purchases when policy allows one active entitlement per buyer/revision. The browser redirect alone must never grant access.

## Search and launch decisions

The current search is a metadata keyword match with curated intent hints. Replace it with semantic ranking plus ordinary keyword matching and filters, using a configured embedding/index service. Index only approved public metadata and previews for paid listings. Search private content only within the authenticated owner's library.

Before enabling paid sales, decide the provider, supported countries/currencies, seller onboarding, payout flow, platform fees, refunds, taxes, and update rights. Set the demo's fixed INR display from configuration once those choices are made. Before launch, complete authentication, role based authorization, a persistent database, moderation, privacy tests, payment webhook tests, and an application security audit. Keep the prototype `noindex` until public content and policies are ready.

## Drafts API (issue 5)

`POST /api/me/prompts` creates a private draft, `GET /api/me/prompts` lists the caller's drafts (titles only), `GET` and `PATCH /api/me/prompts/:id` read and save one draft. All require a verified session and take the owner from it. A draft that is missing or owned by someone else is a 404. Only the owner endpoints return prompt text. Submitting for review and publishing are separate (issue 11, below).

## Profiles API (issue 7)

Profile pages are `/creator/:handle` (case-insensitive) and `/creator/:handle/prompts|skills|workflows?tab=public|private|purchased|starred`. Private, purchased and starred tabs are checked against the session on the server and answer 404 to anyone but the owner. Banned accounts have no profile. `/me` redirects to the signed-in user's profile.

| Operation | Accepts / returns | Authorization |
| --- | --- | --- |
| `GET /api/me/profile` | `{ userId, profile }`; `userId` comes from the server session so clients can reject an identity read for a different cached session | Signed in owner; private, no-store |
| `PATCH /api/me/profile` | `{ displayName, bio?, handle? }`; handle rules, reserved names and a 30-day cooldown are enforced on the server | Signed in owner |
| `POST /api/me/avatar` | The image bytes as the body (PNG, JPEG or WebP, 2 MB max, sniffed); uploaded to Cloudinary with server credentials | Signed in owner |
| `DELETE /api/me/avatar` | Removes the uploaded photo; the stored generated avatar returns | Signed in owner |
| `GET/PUT /api/me/avatar/seed` | Six fresh generated choices / `{ seed }` to keep one | Signed in owner |
| `PUT/DELETE /api/creators/:handle/follow` | Idempotent follow state and the real follower count | Signed in, not yourself |
| `GET /avatars/voxel/:seed` | Generated DiceBear Voxel Art SVG, served as an image with a locked-down CSP and a one-year cache | Public (no user data) |

Who follows whom is stored for the separate admin website only; this app shows counts, never lists.

## Dashboard and private library API (issues 8 and 12)

The library lives in the dashboard (`/dashboard`, `/dashboard/<section>`; old `/library` links redirect). The dashboard never takes a user id or handle from the URL: it always reads the signed-in user from the session. Its own-work lists split every prompt into exactly one list by status:

- **Private**: `status = draft`, `visibility = private`.
- **Drafts**: on the way to publishing: `status = draft` with `visibility = public` (Ready to submit), `submitted` (In review), `changes_requested`, `rejected` (Not approved).
- **Published**: `published`, plus `archived` (no longer listed, owner only).

**Starred** and **Purchases** list every kind (prompts, skills, workflows) from the `star` and active `entitlement` rows, using the same owner-checked queries as the profile tabs. Starred lists only items that are still public. Starring is live (issue 10); until issue 15 lands, Purchases says buying is not connected yet.

- `GET /api/me/library?scope=private|drafts|published&limit=&cursor=` returns one page (titles and metadata, never prompt text) plus counts. `limit` is a whole number capped at 50; `scope`, `limit` and `cursor` may each appear once; anything invalid is a 400.
- `DELETE /api/me/prompts/:id` permanently deletes a prompt that was never published and has no order or entitlement. Otherwise 409.
- `POST /api/me/prompts/:id/visibility` with `{"visibility":"public"|"private"}` moves a draft between Private and Ready to submit. Marking ready needs a description, prompt text and an active hub (422 with the missing fields otherwise).

A missing prompt, a malformed id and someone else's prompt all return the same 404. Edit, delete and visibility changes lock the prompt row first, so they run one at a time. "Ready to submit" does not make a prompt public: every public query also requires `status = published`, which only a reviewer's approval sets.

## Publishing workflow API (issue 11)

All owner-only through `withAuth`; the same 404 for a missing, malformed or someone else's prompt. Bodies are at most 256 bytes.

- `POST /api/me/prompts/:id/submit` with `{"revisionId"}` submits a draft, a version sent back with changes, or an update. 422 with `missing` fields when incomplete (description, prompt text, active hub, and a public preview for paid prompts); 409 when the version is no longer the open one; 429 past 20 submissions a day or 10 waiting.
- `POST /api/me/prompts/:id/withdraw` with `{"revisionId"}` takes a version back out of review (409 once a reviewer has decided).
- `POST /api/me/prompts/:id/update` starts an update of a published or archived prompt (a copy of the live version) and returns its `revisionId`; it answers the same id when one is already open. `DELETE` with `{"revisionId"}` discards an update that is not in review. The live version stays listed until approval.
- `POST /api/me/prompts/:id/archive` and `/restore` unlist and relist the owner's own published prompt. A staff takedown cannot be restored here (409). While unlisted by its owner, a paid prompt stays readable (details page and `GET /api/prompts/:slug`) to buyers with an active entitlement, at its approved version; everyone else gets 404 and it is out of discovery.
- The library rows and `GET /api/me/prompts/:id` carry the open version id, its update state, and the latest note to the creator; internal reviewer notes are never returned.
- Decisions are made by the admin website through database functions; see `docs/review-admin.md`.

## Starring (issue 10)

- Anyone signed in may star any publicly listed prompt, their own included. One star per person per prompt (primary key); repeating a star or an unstar is a no-op.
- Publicly listed means public, published, with a published revision, sample prompts only where `SHOW_SAMPLE_CONTENT` shows them, and an owner who is not actively banned. The API checks all of it. The `star_guard` trigger enforces every part except the sample rule (the database does not know that per-deployment setting), so any other writer, such as the admin website, must apply the sample rule itself.
- `star_count` is changed only by the `star_count_added` / `star_count_removed` triggers, which lock the affected prompt rows in id order. Star and unstar both lock the prompt row before touching the star row (star through `star_guard`, unstar explicitly in its transaction), so parallel stars and unstars of one prompt queue instead of deadlocking. Bulk deletes (account deletion) lock prompts in id order. Postgres still aborts one side of any deadlock it detects; the transaction rolls back, so counts stay exact and the request can be repeated.
- Unstar always works on the caller's own row, even after the prompt is unpublished, and answers the same whether a star existed or not.
- Only counts are public. Who starred a prompt is never served by this app.
- Unpublished or banned-creator prompts keep their star rows but drop out of every list, the Starred section and every total; they come back if republished or the ban ends.
- A banned creator's prompts are unlisted everywhere (explore, search, hubs, tags, details 404, Starred, totals) until the ban ends. Nothing is deleted.

