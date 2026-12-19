# Analytics plan (issue #96)

First-party analytics for Prompy, stored in our own database and read on the admin website. No outside analytics service and no new dependency.

**Status: approved by the owner on 2026-12-19, with the recommended answers in section 7.** Written that day against `main` at `a1adfa3`, before #75, #94 and #95 merged; section 1 describes that moment. The dashboard lives in the admin website (`prompy_admin/`); only collection goes in `prompy/`. Issue status is in [roadmap.md](roadmap.md).

## 1. What exists today

There is no tracking of any kind: no page views, sessions, referrers, copies, search counts, Web Vitals or stored error counts. There is also no privacy page and no consent mechanism.

| Area | Already in the database | Missing |
| --- | --- | --- |
| Traffic | Nothing | All of it |
| Accounts | Sign-up time (`user.created_at`), sign-in methods, verified or not | Sign-in history and activity. `session` rows are deleted on sign-out and refreshed in place, so past active users cannot be rebuilt |
| Discovery | Search index health | Searches, filters, results, clicks |
| Prompt usage | Current stars with their dates | Views, copies, and removed stars (the row is deleted) |
| Publishing | First published date, review decisions, current submission time | Earlier submission times (overwritten when a version is submitted again) |
| Commerce | Orders, payments, entitlements, webhook events | Payment code is not on `main` (#75 is open), and payments run in the gateway's sandbox |
| Health | `cron_run`, embedding jobs and log | Errors and page speed |

Facts in the code that shape the design:

- Only `/` and `/auth*` are public. A shared link to a prompt lands on `/auth?next=...`, so campaign tags end up inside `next`. Without handling this, every shared link would look like a visit to the sign-in page.
- Every page is rendered per request and Next.js prefetches links, so counting views on the server would overcount. Views are counted in the browser.
- **The production database holds sandbox orders:** one paid order of ₹600 and one attempted order of ₹900, both from 2026-12-16. Orders do not record which gateway environment they came from, so the admin overview counts the ₹600 as revenue. It has its own issue below.
- Saving another person's prompt to a collection does not exist in the app, so "saves" will show as not available. Stars are the nearest action.
- `/practice/<slug>` still uses the old sample catalog, so copies there cannot be tied to a real prompt and are not counted.

## 2. Design

```
browser  --(page views, searches, copies, page speed)-->  POST /api/events  -\
server   --(stars, sign-ins, submissions, errors)------------------------------> analytics_event (30 days)
existing tables (users, prompts, reviews, orders) ---------\                        |
                                                            daily job  <------------/
                                                                |
                                              analytics_daily (totals, kept)
                                                                |
                                         admin_analytics_* views --> admin website
```

**Identity, without cookies or browser storage**
- Visitor key: HMAC of IP address and browser string with a random salt that changes every UTC day. The IP is used in memory only and never stored. The salt is deleted by the next night's job, after which a key cannot be recomputed.
- Member key: HMAC of the account id with the same daily salt. Events never hold the account id.
- `analytics_member_day` holds account id and day only. It gives exact active members and retention, and says nothing about what the person looked at.
- When someone signs in, the visitor key stays the same that day, so the visit continues. At sign-up the server looks up that day's first visit and stores the source once per account.
- Limits: a visitor is unique per day, not per week or month. People on one network with the same browser count as one. Changing network counts as two. No cross-device identity for anonymous visitors.

**Session:** events from one visitor key with gaps under 30 minutes, ending at midnight UTC. Duration is last event minus first. One-event sessions have no measurable duration and are left out of the average.

**Never stored:** search text, full URLs, query strings, full referrers, emails, IP addresses, full browser strings, tokens, payment details, prompt text or titles, private prompt ids, error messages, stack traces.

**What is left out of the numbers:** staff accounts, sample prompts, a creator's own views and copies, known bots, automated browsers. Staff who are signed out cannot be recognised, and a bot that behaves like a real browser will be counted.

**Failure rule:** tracking never blocks or breaks a page or action. The browser sends and forgets, the endpoint always answers 204, and server events are written after the response with errors swallowed. Events can therefore be lost; money and sign-up numbers never come from events.

## 3. Event catalog, version 1

Every event also carries: event id, name, version, server time, visitor key, member key (if signed in). Unknown names or fields are refused.

| Event | Sent when | Source | Who | Allowed fields | Used for | Duplicates prevented by |
| --- | --- | --- | --- | --- | --- | --- |
| `page_view` | A page is shown, including in-app navigation | Browser | Both | route pattern from a fixed list, public prompt or hub id, where they came from inside the app, search id, intended route, referrer host (max 100), utm source, medium and campaign (max 50 each), device, browser and OS family, country | Traffic, sessions, landing and exit pages, prompt views, search clicks | Event id is the primary key; one send per navigation |
| `search_performed` | Results for a search or filter are shown (first page only) | Browser | Members | random search id, place (explore, hub, tag, skills, workflows), has text yes/no, names of filters used, result band (0, 1-5, 6-24, 25+), hybrid or keyword | Search use, no-result rate, filter use | Sent once per result set, not on refresh |
| `prompt_copied` | The clipboard write succeeded | Browser | Members | public prompt id, part (main, variant, example) | Copies, view-to-copy | Event id; people counted once per prompt per day |
| `star_changed` | A star row was really added or removed | Server | Members | public prompt id, added or removed | Star and un-star trend | Only when the row count changed |
| `sign_in` | A session was created | Server | Members | method (email, Google, GitHub) | Successful sign-ins | One per created session |
| `library_action` | A private prompt was created, copied or deleted | Server; browser for copies | Members | action only, no id | Private library totals | Only on success |
| `prompt_submitted` | A submission was saved | Server | Members | new or update, free or paid | Submission trend | A retry that changes nothing sends nothing |
| `web_vital` | The browser reports LCP, INP, CLS, FCP or TTFB | Browser | Both | vital name, amount within limits, route, device | Page speed (75th percentile) | Metric's own id |
| `client_error` | The error page is shown | Browser | Both | route, kind from a fixed list | Error count | Event id |
| `server_error` | An unexpected server error is caught | Server | Both | route pattern, kind (page, API, action) | Error count | Counted in one place only |

Retention: raw events 30 days; member days 400 days; sign-up source as long as the account; daily totals (no keys or account ids) kept. Deleting an account deletes its member days and sign-up source.

## 4. Metrics

Source: **R** = existing records (full history), **E** = events (from switch-on), **R+E** = both.

| Metric | Definition | Source |
| --- | --- | --- |
| Page views | `page_view` events, split into public pages and signed-in app | E |
| Visitors | Distinct visitor keys per UTC day. Longer ranges show the daily average, never a sum called "unique" | E |
| Sessions, duration, landing, exit | As defined above | E |
| Channel | Campaign tag, else referrer host, else direct or unknown | E |
| Sign-ups | Accounts created, with verified shown apart | R |
| Sign-ins | Sessions created, by method | E |
| Active members (day, week, month) | Distinct members with a signed-in page view in 1, 7 or 30 UTC days | E |
| Returning members | Active in the range and also active on an earlier day | E |
| Activation | Verified members who, within 7 days of sign-up, copied someone else's prompt or created their first prompt, divided by verified members who signed up at least 7 days ago (only accounts made while collection is on) | R+E |
| Retention | Weekly sign-up groups; share active in week N | R+E |
| Search use, no-result rate | Searches; those with 0 results divided by all searches with text | E |
| Search to prompt view | Searches followed by a prompt opened from those results, divided by searches. Opening in a new tab is not linked | E |
| Prompt views, copies, stars | Totals and people per day, plus top prompts and hubs | R+E |
| View to copy, view to star | People who copied or starred a prompt on a day they viewed it, divided by people who viewed it that day | E |
| New creators | First submission in the range (from switch-on); first published prompt (full history) | R+E |
| Published, review results, time to review | From publish dates and `review_decision`; time is decision minus submission, median and slowest | R (latest submission only), then R+E |
| Checkout attempts, paid orders, failed payments | Order and payment records, live ones only | R, not available until payments are live |
| Sales value and Prompy revenue | Sales value is the order amount; Prompy revenue is the platform fee. **Wallet top-ups are customer money, not revenue**, and show apart | R, not available until payments are live |
| Page speed, errors | 75th percentile per metric; error counts and errors per 1,000 page views | E |
| Job and search index health | Existing pages, linked | R |

Not available from the app: uptime, function timeouts, memory, database load and requests that never reach the app. Those stay in the Vercel and Neon dashboards.

With 16 accounts today, percentages will jump around. Every rate shows its counts beside it.

## 5. Order of work

| Step | Issue | Needs |
| --- | --- | --- |
| 1 | #98 Admin page from existing data | Nothing; useful straight away. Commerce stays "not live" until #97 lands |
| 2 | #97 Keep sandbox orders out of revenue | #75 and #95 merged; must land before any real payment |
| 3 | #99 Event catalog and tables | Plan approval |
| 4 | #100 Collection endpoint | #99 |
| 5 | #101 Page views and traffic sources | #100 |
| 6 | #102 Product events | #100 |
| 7 | #103 Daily totals and retention | #99, then #101 and #102 |
| 8 | #108 Privacy notice and switch-on | Owner decisions; #103 so old data is deleted from day one |
| 9 | #105 Traffic and engagement pages | #98, #103 |
| 10 | #106 Discovery, prompts and health pages | #98, #103, #104 for health |
| 11 | #104 Page speed and errors | #100; can move earlier |
| 12 | #107 CSV export | #105 |

Switch on (step 8) as early as it is safe: days before collection starts can never be filled in later.

## 6. Running cost

No new service. Each tracked event is one Vercel function call and one or two small database writes; the daily job is one scheduled run. Estimate: 300 to 400 bytes per event with indexes, so 1,000 events a day kept for 30 days is about 10 MB. The database is 13 MB today and its branch limit is 1 GB. A cap of 20,000 events a day keeps raw events near 200 MB at worst; a day that reaches the cap is marked incomplete.

## 7. Decisions (the owner accepted every recommended answer)

1. **Anonymous identity.** Recommended: no cookies, unique per day. A first-party cookie would count weekly visitors better but makes consent harder.
2. **Retention.** Recommended: 30 days raw, 400 days for member days, totals kept.
3. **Country.** Recommended: country only, from the header Vercel already adds. No city or region.
4. **Browser privacy signals.** Recommended: respect Do Not Track and Global Privacy Control, and accept a lower count.
5. **Time zone.** Recommended: UTC days, the same as the rest of the admin site, labelled on the page. Daily uniques cannot be moved to another time zone later.
6. **Activation.** Recommended: a copy or a first prompt within 7 days.
7. **Switch-on.** Recommended: collection stays off until a privacy notice is published. The owner should get advice on which privacy rules apply (India's DPDP Act, and the EU or UK if there are visitors there). Not using cookies does not by itself mean consent is not needed.
8. **Access.** Recommended: admins and the superadmin, not reviewers.
9. **Sandbox orders in production.** Recommended: mark them as test orders and keep them, rather than delete them.

## 8. Standing rules for every issue

Related issues share a PR (owner, 2026-12-19), `context/` updated in it. Tests use `node:test` only. Migrations are tested on a Neon test branch and reach production only after the owner approves.
