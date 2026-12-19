# Analytics

First-party analytics, stored in Prompy's own database and read on the admin website. No outside service, no
cookies, nothing kept in the browser. The plan and its decisions: `context/analytics-plan.md`.

**Collection is off.** It runs only when `ANALYTICS_ENABLED=on` *and* the app is the Vercel production deployment.
The owner switches it on after a privacy notice is published (issue #108). The browser does not send anything yet
(issue #101), and the server does not record its own events yet (issue #102).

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
  most 50 letters, digits, spaces and `_ . + -`, with no run of nine digits, so an email, link or phone number never fits.
- `country` is the two-letter code Vercel adds to the request. No city or region.

To add or change an event: change the catalog, this page and the name list in the database
(`analytics_event_name`) together. Raise the event's version when a field changes meaning.

## Who a visitor is

- **Visitor key:** an HMAC of the address and browser string with a random value (the salt) that changes every UTC
  day. The address is used in memory only. The salt is deleted after 48 hours (issue #103); after that a key cannot
  be worked out again.
- **Member key:** the same HMAC over the account id. An event never holds the account id.
- So a visitor is unique **per day only**. Two people on one network with the same browser count as one, and a
  person who changes network counts as two. Weekly or monthly unique visitors do not exist.

## Never stored

Search text, full addresses, query strings, full referrers, emails, names, IP addresses, full browser strings,
tokens, payment details, prompt text or titles, private prompt ids, error messages and stack traces.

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
| `analytics_signup_source` | Where an account first came from | Until the account is deleted |
| `analytics_daily` | Daily totals, with no keys or account ids | Kept |
| `analytics_salt` | One random value per UTC day | 48 hours |
| `analytics_status` | When collection started or stopped, and incomplete days | Kept |

The daily job that fills `analytics_daily` and deletes old rows is issue #103. **Do not switch collection on before
it is live**, or nothing is deleted on time. The admin website reads `admin_analytics_daily` and
`admin_analytics_status` only; its role has no right on any of these tables.

## Running it locally

Set `ANALYTICS_ENABLED=on` and `ANALYTICS_ALLOW_LOCAL=on` in the shell with `DATABASE_URL` pointing at a **test**
database. The second setting is ignored on Vercel, so a preview never collects.

## Known limits

- Staff who are signed out cannot be recognised, and a bot that behaves like a normal browser is counted.
- An iPad in its default mode says it is a Mac, so it counts as a desktop.
- Browsers that block the request, or ask not to be tracked, are missing.
