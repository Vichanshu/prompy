# Analytics

First-party analytics, stored in Prompy's own database and read on the admin website. No outside service, no
cookies, nothing kept in the browser. The plan and its decisions: `context/analytics-plan.md`.

**Collection is off.** It runs only when `ANALYTICS_ENABLED=on` *and* the app is the Vercel production deployment.
The owner switches it on after a privacy notice is published (issue #108). While it is off the browser sends nothing.
`web_vital`, `client_error` and `server_error` are in the list but nothing sends them yet (issue #104).

The code is the source of truth: `lib/analytics/catalog.ts`. A test fails when an event or field is missing here.

## Events, version 1

Every event has an id, a name, a version, the server's time, a visitor key and, for members, a member key.
"Members" means the event is dropped when nobody is signed in.

| Event | Recorded when | Sent by | Who | Fields | Question it answers |
| --- | --- | --- | --- | --- | --- |
| `page_view` | A page is shown, including moving inside the app | Browser | Everyone | `route`, `promptId`, `hubId`, `from`, `searchId`, `intended`, `referrerHost`, `utmSource`, `utmMedium`, `utmCampaign`; the server adds device, browser, system and country | What people visit and where they come from |
| `search_performed` | Results for a search or filter are shown, first page only | Browser | Members | `searchId`, `place`, `hasText`, `filters`, `results`, `mode` | Does search find things? |
| `prompt_copied` | The copy to the clipboard worked | Browser | Members | `promptId`, `part` | Which prompts get used? |
| `star_changed` | A star was really added or removed | Server | Members | `promptId`, `change` | Are stars rising or falling? |
| `sign_in` | A session was created | Server | Members | `method` | How do people sign in? |
| `library_action` | A private prompt was created, copied or deleted | Server; the browser may send only `copied` | Members | `action` (never which prompt) | Is the private library used? |
| `prompt_submitted` | A submission was saved | Server | Members | `submission`, `access` | How much is being submitted? |
| `web_vital` | The browser reports a page speed number | Browser | Everyone | `route`, `vital`, `amount`; the server adds the device | Is the site fast enough? |
| `client_error` | An error page is shown | Browser | Everyone | `route`, `error` | How often do pages break? |
| `server_error` | An unexpected server error is caught | Server | Everyone | `route`, `error` | How often does the server fail? |

What the fields may hold:

- `route`, `from` and `intended` come from a fixed list of page patterns such as `/prompt/[slug]`, never the address.
- `promptId` is kept only for a prompt anyone can see in the listings at that moment; `hubId` only for an active hub.
- `searchId` is random. The search text is never sent. `filters` lists which filters were used, not their values.
  `results` is a band: 0, 1-5, 6-24 or 25+.
- `referrerHost` is a host name of at most 100 characters (no path, never an IP address). The `utm` fields are at
  most 50 letters, digits, spaces and `_ . + -`, with no run of nine digits even after spaces and punctuation are removed, so an email, link or phone number never fits.
- `country` is the two-letter code Vercel adds to the request. No city or region.

To add or change an event: change the catalog, this page and the name list in the database
(`analytics_event_name`) together. Raise the event's version when a field changes meaning.

## Who a visitor is

- **Visitor key:** an HMAC of the address and browser string with a random value (the salt) that changes every UTC
  day. The address is used in memory only. The salt is deleted by the next night's job, within about 26 hours (issue #103); after that a key cannot
  be worked out again.
- **Member key:** the same HMAC over the account id. An event never holds the account id.
- So a visitor is unique **per day only**. Two people on one network with the same browser count as one, and a
  person who changes network counts as two. Weekly or monthly unique visitors do not exist.

## What the browser does

`<Analytics />` is in the root layout only while collection is on. It sends one `page_view` for each page shown;
prefetches, re-renders and new filters on the same page send none. Pages with a part in the address (such as `/tags/[slug]`) report themselves,
because only they know what was shown, or that nothing is there. Events are sent about a second later, or when the page is left, and never retried.

- `from`, and the search a prompt was opened from, are remembered in page memory only. A full page load forgets them.
- Referrer and campaign tags are read on the first page of a visit. From a sign-in link (`/auth?next=...`) only the
  wanted page's pattern and its campaign tags are read, never the rest of the address or a token.
- A search counts once in a tab: not for the next page, coming back to it, or a refresh.
- A copy counts after the clipboard accepted it; a second click while the button still says "Copied" does not.

The server records stars, sign-ins, submissions and private-library actions after the change is saved and the
answer is sent. A failure is logged and changes nothing. A repeated request that changes nothing records nothing.

**Where a sign-up came from:** when an account is created, the server looks for the first page view this browser sent
that day and keeps its page and source, once. With none (another device, an earlier day, a blocked request) the row is
empty, which means unknown. Accounts made while collection is off, or by someone who asked not to be tracked, have no row.

## Never stored

Search text, full addresses, query strings, full referrers, emails, names, IP addresses, full browser strings,
tokens, payment details, prompt text or titles, private prompt ids, error messages and stack traces.

## What reads these totals

The Trending page (issue #127) reads `prompt_viewers` and `prompt_viewers_copied` (dimension `prompt`) for the
last 7 or 30 days to score prompts; its nightly job runs at 02:30 UTC, after the daily totals are built. It
collects nothing new. A prompt with no totals for the period (collection off, or no views) counts no copiers
but can still be ranked on its stars alone: the viewer-days gate is switched off for now. Analytics keeps only
the top 500 prompts per day, so a prompt below that line loses its copies in the score (a known limit).

## The endpoint

`POST /api/events` takes `{ "events": [{ "id", "name", "version", "data" }] }`, at most 10 events and 8 KB, and
always answers 204 with no body. It is open to signed-out visitors, from our own pages only (origin check).

It drops, without saying so: unknown names, versions and fields; staff accounts; known bots and automated
browsers; browsers sending Do Not Track or Global Privacy Control; repeats of the same event id. A member's own
prompts are marked (`is_own`) and left out of performance numbers.

Limits: 60 events a minute per visitor key and 20,000 a day for the whole site. A day that reaches the total is
marked `incomplete` in `analytics_status`.

A failure is logged without its message and the answer is still 204, so events can be lost. Money and sign-up
numbers never come from events.

## Tables

| Table | Holds | Kept |
| --- | --- | --- |
| `analytics_event` | The events above | 30 days |
| `analytics_member_day` | Account and day, for active members and retention | 400 days, or until the account is deleted |
| `analytics_signup_source` | Where an account first came from, and whether it copied someone else's prompt in its first week (yes or no) | Until the account is deleted |
| `analytics_daily` | Daily totals, with no keys or account ids | Kept |
| `analytics_salt` | One random value per UTC day | Until the next night's job |
| `analytics_status` | When collection started or stopped, and incomplete days | Kept |

The admin website reads `admin_analytics_daily` and
`admin_analytics_status` only; its role has no right on any of these tables.

## The daily job

`GET /api/internal/analytics-daily` (Vercel Cron, 02:00 UTC, `CRON_SECRET`) builds yesterday's totals, catches up on
missed days while their events exist, and deletes old rows. It also deletes while collection is off.

- A day is replaced in one transaction, so building it twice gives the same rows.
- A day still unbuilt, or marked after a failed run, is built again while its events exist, even past 30 days.
  Events of a day that keeps failing stay until it succeeds, so act on a failed run on the Jobs page.
- A day that fails keeps its old totals, is marked `incomplete`, and loses the mark when a later run succeeds. A day
  marked while it was still running lost events for good and keeps the mark.
- Raw events are never deleted before their day has totals.
- A day with collection off has no rows at all: that is "not available", not zero.

Each total is one row: day, metric, dimension, label, number. An empty dimension is the whole day. A list keeps its
500 largest labels a day. `unknown` means the value was missing.

| Metric | Counts | Dimensions |
| --- | --- | --- |
| `page_views`, `visitors` | Page views; different visitors that day (never add days together) | area, route, device, browser, os, country; device, country |
| `sessions` | Visits: events of one visitor with gaps under 30 minutes, ending at midnight UTC, with a page view | channel (campaign, referral, direct), referrer, source, medium, campaign, landing, exit, device |
| `timed_sessions`, `timed_session_seconds` | Sessions with two events or more, and their length; divide for the average | |
| `sign_ins`, `signups` | Sessions created; accounts created, staff left out | method; channel, referrer, source, campaign, landing |
| `active_members_1`, `_7`, `_30`, `returning_members` | Members with a signed-in page view in that many days; those also active on an earlier day | |
| `searches`, `text_searches`, `text_searches_empty`, `searches_opened` | Searches; with text; with text and no result; followed by a prompt opened from the results | place, results, mode, filter |
| `prompt_views`, `prompt_copies`, `stars_added`, `stars_removed`, `hub_views` | Events, without the creator's own | prompt, from, part; hub |
| `prompt_viewers`, `prompt_viewers_copied`, `prompt_viewers_starred` | One per person and prompt viewed that day; those who also copied or starred it that day | prompt |
| `submissions`, `library_actions`, `client_errors`, `server_errors` | Events | kind, access; action; kind, route |
| `vital_p75`, `vital_samples` | 75th percentile in milliseconds (layout shift in thousandths), and how many were measured | `lcp`, `lcp_device`, `lcp_route` and so on |
| `activation_members`, `activated_members` | Verified members with a sign-up row who joined 7 days before; those who copied someone else's prompt or created one within 7 days | |
| `retention_members`, `retained_members` | Written on Sundays: the size of each weekly sign-up group, and how many were active that week, for 12 weeks | `week_N`, labelled by the group's Monday |

## Switching it on and off

Before switching on (issue #108):

1. Get advice on which privacy rules apply (India's DPDP Act, and EU or UK rules if there are visitors there) and
   whether consent is needed. **If it is, do not switch on:** a consent step has to be built first.
2. Approve the wording of `/privacy` and set `PRIVACY_CONTACT_EMAIL` to a shared contact address.
3. Check that production has every migration and that the admin Jobs page shows the `analytics-daily` job running.

**Switch on:** set `ANALYTICS_ENABLED=on` in the app's Vercel production settings and redeploy. **Switch off:** remove
it and redeploy. The daily job keeps deleting old rows while it is off.

**Check after switching on:** signed in as a verified member who is not staff, open a page, search and copy a prompt. The admin
Analytics page shows today's counts so far; the next morning it shows the day's totals and the start date.

**Delete everything** (cannot be undone):

1. Switch off, redeploy, and wait five minutes so requests already running have finished.
2. Do the next steps away from 02:00 UTC, when the daily job runs, and check the admin Jobs page shows it is not running.
3. Take a Neon backup branch, then run:

```sql
TRUNCATE analytics_event, analytics_daily, analytics_status, analytics_member_day, analytics_signup_source, analytics_salt;
DELETE FROM api_rate_limit WHERE key LIKE 'events:m:%' OR key = 'events:d';
```

4. Check that all six tables are still empty the next day, after the daily job.
5. The backup branch still holds what was deleted: delete it within 7 days. If production is ever restored from it
   before then, delete everything again.

**Check a number by hand** (for a finished day whose daily job succeeded, while its events still exist):

```sql
SELECT count(*) FROM analytics_event WHERE day = 'YYYY-MM-DD' AND name = 'page_view';
SELECT total FROM analytics_daily WHERE day = 'YYYY-MM-DD' AND metric = 'page_views' AND dimension = '';
```

## Running it locally

Set `ANALYTICS_ENABLED=on` and `ANALYTICS_ALLOW_LOCAL=on` in the shell with `DATABASE_URL` pointing at a **test**
database. The second setting is ignored on Vercel, so a preview never collects.

## Known limits

- Staff who are signed out cannot be recognised, and a bot that behaves like a normal browser is counted.
- An iPad in its default mode says it is a Mac, so it counts as a desktop.
- Opening a search result in a new tab is not linked to the search.
- Browsers that block the request, or ask not to be tracked, are missing.
- Two visitors on one network with the same browser share a key for a day, so a new account can be given the
  other one's source.
- Switched off before the next night's job, a day with no events at all gets no totals.
