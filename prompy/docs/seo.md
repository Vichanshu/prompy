# SEO plan and what is built (issue #19)

Goal: when someone searches for what Prompy is (a prompt hub, a skills hub, prompt
storage, a prompt or skills marketplace), or for how to do something with AI, Prompy
should be among the results, and as high as honest work can get it. Nobody can promise
first place; this file records what is built, what search engines see, and what
only the owner can do.

## What was wrong (audit, 2026-12-22)

- Every page carried `noindex, nofollow`, and `proxy.ts` sent every page except the
  landing page to sign-in, so search engines could read almost nothing.
- No `robots.txt`, no `sitemap.xml`, no canonical links, no Open Graph or Twitter tags,
  no structured data, and generic titles and descriptions.
- Unknown addresses answered with the sign-in page.

## What guests can now open

`lib/auth/public-pages.ts` is the only list (deny by default): landing, `/explore`,
`/skills`, `/workflows`, `/hubs`, `/hubs/*`, `/tags`, `/tags/*`, `/creators`,
`/creator/*`, `/trending`, `/prompt/*`, `/privacy`, `/auth*`. Everything personal,
paid or staff-facing stays behind sign-in (dashboard, wallet, settings, create,
checkout, practice, collections, which are sample content). `/api/*` answers 401 without
a session, except the routes that carry their own check instead of a session: Better
Auth's `/api/auth/*`, `/api/events` (page-view events, origin-checked, always 204),
`/api/webhooks/*` (payment gateways, verified by signature) and the cron routes under
`/api/internal/*` (checked against `CRON_SECRET`). See `proxy.ts`.

## The half prompt for visitors

- A **free** prompt shows a visitor without an account the opening half: at most 50%
  of the text and never more than 2,000 characters, cut at a line or word, never inside
  a `{placeholder}` (`lib/prompt-detail/guest-preview.ts`).
- The cut happens **on the server** in `lib/server/prompt-access.ts`
  (`readPromptPreview`, which takes only a guest decision). The rest of the text is not
  in the HTML, the page data, the sitemap or any metadata, so nothing can be revealed in
  the browser. The blurred lines are empty bars, not text.
- Copy, "fill placeholders", the practice page, starring, reporting and buying need an
  account. The sign-in card links to sign-up and sign-in and returns to the prompt.
- An account whose email is not verified counts as a guest (`getViewerId`).
- A **paid** prompt is unchanged: public preview and example output only.
- Search for guests is by keywords only (no embedding cost), with an anonymous,
  keyed-hash rate limit.

## What search engines see

| Thing | Where |
| --- | --- |
| Title, description, canonical, Open Graph, Twitter | `lib/seo/metadata.ts` (`pageMetadata`, `listingMetadata`); copy in `lib/seo/copy.ts` |
| Index only in production; previews and local runs never | `lib/seo/site.ts` (`indexable`) |
| Search, filter, sort and page views: canonical to the plain page and `noindex` | `isFilteredView` |
| New pages are `noindex` until they opt in | root `app/layout.tsx` |
| `robots.txt` with private paths and the sitemap | `lib/seo/robots.ts` |
| `sitemap.xml`: static pages, hubs, tags, creators and every public prompt, read fresh | `lib/seo/sitemap.ts`, `lib/server/sitemap-source.ts` |
| Structured data: Organization, WebSite with search box, CreativeWork + BreadcrumbList on prompts, BreadcrumbList on hubs and tags | `lib/seo/json-ld.ts`, `components/seo/json-ld.tsx` |
| `llms.txt` for AI assistants | `app/llms.txt/route.ts`, `lib/seo/llms.ts` |
| Share picture | `app/opengraph-image.tsx` (brand text only) |
| Landing page questions (real text for people and search) | `components/home/home-faq.tsx`, `lib/seo/faq.ts` |

Structured data and metadata use public listing fields only, never prompt text.

## What only the owner can do (not code)

1. **Verify the site in Google Search Console and Bing Webmaster Tools** (DNS or HTML tag)
   and submit `https://www.prompy.tech/sitemap.xml`. Without this, indexing is slow and
   there is no data. The owner must do this with their own account.
2. **Backlinks**: list Prompy on Product Hunt, awesome-lists, Hacker News "Show HN",
   relevant subreddits and communities (follow each one's rules). Links from established
   sites are the biggest ranking factor and no code creates them.
3. **Content**: every published prompt is a page that can rank. Grow the library through
   the curation screen and creators. Write each prompt's summary as the question it
   answers ("Prompt to turn lecture notes into a revision plan").
4. **Check results** after two to four weeks in Search Console: impressions, clicks,
   pages indexed, and queries; adjust titles of pages that get impressions but no clicks.

## Limits worth knowing

- **Sitemap size.** One sitemap file holds at most 50,000 addresses. Fixed pages, hubs,
  tags and creators come first, then prompts newest first, so beyond that limit the
  oldest prompts would be left out. Far from today's size; split into several sitemaps
  (`generateSitemaps`) before the library nears it. Every public tag is listed (the
  sitemap does not use the 200-tag menu limit).
- **Trending periods.** `/trending` and `/trending?period=month` are separate charts with
  their own canonical address and are both indexable; a hub filter or page number on
  either is `noindex` with the period's address as canonical. This is the one exception
  to "filter views are not indexed".
- **Guest search** never schedules indexing work: only a signed-in search does, because
  indexing spends the shared free embedding allowance.
- **Unverified accounts** are treated as guests on public pages (prompt, creator and
  collection views), and the sign-in pages send them to email verification.

## Not done yet (follow-ups)

- **Speed**: pages are rendered per request (they read the session). Caching guest views
  at the CDN, or splitting the signed-in parts into client islands, would cut the first
  byte time. Measure Core Web Vitals on production first.
- Collections are sample content and stay private; give them real content before opening.
- Hub landing pages could carry longer written guides for the main search terms.
- Per-prompt share pictures (title on the picture), once the brand picture is not enough.
- A `HowTo` or `FAQPage` markup per prompt if a prompt's FAQ field is added.
