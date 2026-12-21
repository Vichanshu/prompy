# What Prompy is

Prompy is a website where people discover, use, save and publish AI prompts,
both free and paid. The name is **Prompy**; never use the earlier working name.

The member site's logo is the owner-supplied toucan, with the slogan
**Stop Guessing. Start Prompting.** Loading states carry
**Every Token Counts—Start with a Proven Prompt.** (issue #132).

Production site: https://www.prompy.tech (the `www` origin is canonical; see
`architecture.md`).

## Why it exists

The founder was studying from PDFs and presentations and could not find prompts
that fit the task. Prompy makes practical prompts easy to find and shows what
each one actually produces.

## Who it is for

A broad audience: students, chartered accountants, professionals, creators, and
anyone who uses AI for everyday tasks. Many users do not know prompt-engineering
terms, so the product must stay approachable.

Content comes from two sources: community users, and the Prompy team through a
clearly marked official creator profile.

## Core features

1. **Free prompts.** Detail page with two panels: the full prompt with a copy
   button on the left, a labelled "Example output" on the right. Show any sample
   input used, the AI model, and the test date when known. Placeholders must be
   easy to spot and replace.
2. **Paid prompts.** Same layout. Before purchase the prompt is blurred and
   locked, the price and an unlock action are shown, and the example output stays
   visible. After a *verified* purchase the full prompt unlocks and is reachable
   from the buyer's library. **The lock is enforced by the server**: locked text
   never reaches an unauthorized browser, API, search preview, page source or
   metadata. Creators choose free or paid for each public prompt.
3. **Categories (hubs) and tags.** Hubs group prompts by need (for example
   students and education, accounting and CA workflows, work and productivity,
   writing, careers, business and marketing, coding, everyday life). These are
   examples, not a fixed taxonomy. Tags cover tasks, topics, languages, output
   types and AI tools.
4. **Private prompts.** A personal library to create, save, edit, organize, copy
   and reuse your own prompts. Visible only to the owner, enforced by backend
   authorization. Never shown in public profiles, search, feeds, hub pages or
   public counts. A private prompt can later be published, free or paid.
5. **Authors and profiles.** Every public prompt credits its author (name,
   username, avatar, profile link). Profiles show only published public prompts,
   never drafts, private prompts, payment details or private account data.
   Authorship and review status are separate things.
6. **Semantic search.** Search by describing the need ("I have a long PDF and an
   exam tomorrow"), combined with keyword search and filters (hub, free/paid,
   AI tool, language, tags). Paid results use only public descriptions and
   previews. Private prompts are searchable only inside the owner's library. If
   the semantic service is not configured, say what is missing and label the
   fallback; never call keyword search "semantic".
7. **Stars.** Star and unstar public prompts, like GitHub stars. Sign-in
   required, one star per user per prompt, real public counts, a personal starred
   page. Starring a paid prompt does not unlock it.
8. **Publishing.** Draft, preview and submit. A listing has title, short
   description, prompt text and placeholders, hub and tags, free or paid and
   price, example output, sample input, AI model, usage notes and limitations,
   attribution. Workflow statuses: Draft, Submitted, Published, Changes
   requested, Rejected, Archived. Visibility, publication status and price are
   independent fields. Authorship always comes from the signed-in account.
9. **Quality and trust.** Task-focused titles, examples tied to the prompt shown,
   duplicate and spam handling, reports (broken, misleading, copied, unsafe),
   review of public submissions, and a clear difference between community,
   reviewed and tested content (tested means a real test record with model and
   date). **Never invent** star counts, purchases, reviews, test results or
   creator activity; label seeded or demo data clearly. Use synthetic or
   authorized example material only.

## Payments

Grant access only after verified server-side payment confirmation; handle
failed, cancelled, repeated and duplicate payment events safely. Seller
onboarding, payouts, platform fees, refunds, taxes and supported countries are
not decided yet and must stay configurable. Prices are shown in INR today. Never
present a fake checkout as working.

Decided 2026-12-19 (issue #92), replacing direct purchase once built:

- Buyers top up a **wallet** and buy from it. Money they add can be spent, never
  withdrawn. Refunds are not offered.
- Sales earnings (price minus the platform fee) can be spent or withdrawn.
  Withdrawals are on request and **paid by staff by hand**; no gateway split or
  payout product. Payout details are asked for at the first withdrawal.
- Anyone may post free prompts. Publishing a **paid** prompt needs at least 50
  stars received or at least 5 approved prompts.

## User experience

- Keep the visual style already established in the app (dark terrain-contour
  home, black engraved artwork).
- Desktop detail page: prompt left, example output right. Mobile: stacked or
  Prompt / Example output tabs.
- Loading, empty, error and success states; no-results guidance; keyboard
  accessible controls; readable contrast; responsive layouts.

> The original spec said visitors could browse without signing in. That was
> **changed on 2026-12-12**: every page except the landing page and `/auth`
> now requires sign-in (see `decisions.md`).

## Key user journeys

- Browse and copy a free prompt.
- View a paid prompt's example without receiving its locked text.
- Purchase and unlock a paid prompt.
- Create and reuse a private prompt.
- Star and unstar a public prompt.
- Publish a prompt with author attribution and an example.
- Search by meaning and filter results.
- Confirm one user cannot access another user's private prompts.

## Out of scope for the first version

Live AI generation inside Prompy, user uploads for processing, comments,
messaging, subscriptions, bundles and live AI chat. (A small follow system was
added with profiles in PR #29, which is still open.)

## Product areas

Home and discovery, hub pages, search results, prompt detail, creator profiles,
create/edit prompt, personal library (private, starred, purchased, drafts,
published), sign-in and settings, purchase and purchased access, and admin
review and reporting. Admin and moderation live on a **separate admin website**
that shares the same database (see `architecture.md`).
