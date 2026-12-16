# Search

Prompy's search (issue #9) combines meaning-based (semantic) search and keyword
search over **published public prompts only**, with filters for hub (category),
format, price, language, AI tool and tags. When meaning-based search cannot run,
search answers on keywords alone and the page says so in plain words.

## How a search runs

1. **Parse.** `parseBrowseParams` (`lib/discovery/query.ts`) cleans `q` (NFKC,
   control characters removed, at most 100 characters and 16 words) and the filters.
   Malformed values are dropped.
2. **Limits.** At most 120 searches a minute per user (429 above that) and 30
   meaning-based searches a minute per user (keyword-only above that). Counters
   live in `api_rate_limit` and are updated in one atomic statement.
3. **Query vector.** Qwen3-Embedding-0.6B with a task instruction, then bge-m3 if
   Qwen3 fails or times out (1.5 s each). Vectors are cached in memory (10 minutes)
   and in `search_query_embedding` (30 days since last use), keyed by a SHA-256
   hash; the query text is never stored. A model that fails 3 times in a row is
   skipped for 60 seconds on that server.
4. **Two retrievers in parallel**, each returning up to 100 candidates, with the
   same filters inside their SQL (`lib/server/search/legs.ts`):
   - Keyword: `websearch_to_tsquery` in English and plain-word form against
     `search_document.search_tsv`, ranked by `ts_rank_cd`.
   - Semantic: cosine distance in `search_embedding`, only vectors of the model that
     embedded the query, using that model's partial HNSW index with pgvector 0.8
     iterative scans. Candidates below a cosine similarity of 0.3 are dropped.
5. **Fusion.** Weighted Reciprocal Rank Fusion, `score = Σ w / (60 + rank)`, equal
   weights, capped at 200 results (`lib/search/fusion.ts`). Ties go to the better
   keyword rank, then more stars, then id.
6. **Page.** 24 cards, loaded with the same `cardSelect` as listings (never prompt
   text). Page tokens (`lib/search/cursor.ts`) hold an offset and a fingerprint of
   the query, filters, sort and mode; any other token shows page 1.

Without a query, browse pages keep the keyset-paged listing.

## What is indexed

`prompy_search_refresh(prompt_id)` (migration `20261214000000_hybrid_search`) builds
`search_document.embed_text` from the **published revision's public fields**: title,
summary, intended use, hub name, tag names, AI tool names and best model. Paid
prompts add only their public `locked_preview`. Prompt bodies, variant bodies,
examples, drafts and private prompts are never read. Triggers on `prompt`,
`prompt_revision`, `revision_tag`, `hub` and `tag` keep rows in sync, so the seed
script, this app and the admin website all index the same way. Unpublishing removes
the row and its vectors.

When the text changes, the function queues one `search.embed` job in `job_outbox`
(a unique index allows one waiting job per prompt). Jobs are processed:

- after a search response, at most 16 jobs, once every 30 seconds per server;
- by Vercel Cron once a day: `GET /api/internal/search-index` with
  `Authorization: Bearer $CRON_SECRET` (404 without it), which also prunes old jobs,
  cached query vectors and counters;
- by the admin website's "run now" (POST, see below);
- by `npm run search:index` (first backfill, catch-up runs).

Each job embeds the text with every model that lacks a current vector. A vector is
stored only if the prompt's text still has the hash that was embedded, so a change
during the call never leaves a mismatched vector. Failures back off 1, 2, 4, 8,
16 minutes, then hourly, and give up after 8 attempts. `last_error` holds only a
short reason such as `embedding http 429`.

## Staying inside the free tier

Both models run on Cloudflare Workers AI's free plan (10,000 Neurons a day, about
9.3M tokens for these models). A daily budget of 7M estimated tokens, counted in
`api_rate_limit`, covers indexing and queries together. When it is used up, search
runs on keywords ("unavailable right now") and jobs wait until 00:00 UTC.

## What users see, and what only admins see

Users see only whether a search used meaning and keywords or keywords only, and why
(`lib/search/messages.ts`): not set up, switched off, unavailable, or rate limited.
The API's `search` object has `mode`, `fallbackReason`, `unindexed` and `capped`.
No page or API response names a model, a provider, a vector or per-prompt index
state.

## Admin website: embedding status, jobs, log and controls

The admin website (separate site, same database, role `prompy_admin_site`) gets
everything it needs from views and functions, without access to vectors or the
embedding provider.

**Read (views):**

| View | One row per | Use it for |
| --- | --- | --- |
| `search_index_status` | prompt and model | Which model embedded which prompt, `embedded_at`, `is_current`, `text_changed_at`, latest job state |
| `search_embedding_jobs` | embedding job | Job queue: `status` (pending, running, done, failed), `attempts`, `run_after`, `last_error`, prompt slug and title |
| `search_embedding_log` | prompt, model and attempt | Full log: `outcome` (embedded, stale, failed, budget), short `error`, estimated `tokens`, `duration_ms`, `run_source` (search, cron, script, admin) |

The log is kept 90 days and finished jobs 7 days (pruned by the daily cron). Errors
are short reasons such as `embedding http 429`; prompt text, vectors and provider
responses are never stored.

**Act (functions, run with their owner's rights):**

- `SELECT prompy_search_admin_reindex(ARRAY['<prompt id>']::uuid[], false);`
  queues embedding for those prompts if a model lacks a current vector. Pass
  `NULL` instead of the array for every indexed prompt. Pass `true` to drop the
  existing vectors first and embed again with both models. Returns how many
  prompts now have a waiting job, due at once.
- `SELECT prompy_search_admin_retry_failed();` gives failed jobs a fresh set of
  attempts, due at once, and returns how many.

**Run now:** queued jobs otherwise run after searches and from the daily cron. To
run them immediately, the admin website's server calls

```
POST https://www.prompy.tech/api/internal/search-index
Authorization: Bearer <SEARCH_ADMIN_SECRET>
```

which processes jobs for up to about 45 seconds and returns counts
(`claimed`, `done`, `retried`, `failed`, `budgetReached`, `backlog`). Call it again
only while the last call made progress: stop when `claimed` is 0 or
`budgetReached` is true, even if `backlog.pending` is above zero. Jobs waiting for a
retry time or for tomorrow's allowance are not due yet, and `backlog.pending` also
counts jobs another server is running. Keep `SEARCH_ADMIN_SECRET` on the admin
website's server only; it is separate from `CRON_SECRET`, so either can be rotated
alone. Without the right secret the route answers 404.

**Admin pages (issue #50):** the admin website's Search index page shows these views, today's budget (view `admin_search_budget`, one row) as a usage bar, and offers re-index, retry failed and Run now. Run now writes `search.run_now` through `prompy_admin_search_log_run`.
**Run log (issue #51):** every run of the search-index route (the daily cron, Run now) and of `npm run search:index` is recorded in `cron_run` through `prompy_cron_run_start` / `_finish` (migration `20261216070000_cron_run_log`): who started it (`vercel-cron`, `admin`, `script`), when, the status (`ok`, `partial` when the budget ran out or jobs gave up, `failed` when it threw) and counts, with a short reason only (the error's class name, never its text). Recording never fails a run. The daily run deletes runs older than 180 days. The admin website's Cron and jobs page reads `admin_cron_runs` and `admin_job_overview` and shows a red badge when no scheduled run has finished in 26 hours.

**Grants:** migration `20261215010000_admin_database_role` creates the role
`prompy_admin_site` and grants it `SELECT` on `search_index_status`,
`search_embedding_jobs` and `search_embedding_log`, and `EXECUTE` on the audited wrappers
`prompy_admin_search_reindex(actor, uuid[], boolean)` and
`prompy_admin_search_retry_failed(actor)`, which check the actor is an admin and
write the `audit_log` row themselves. The role cannot run the two functions
below directly. The full list is in
[admin-database.md](admin-database.md). It does not need to be run by hand.

The views run with their owner's rights, so the admin role needs no access to the
underlying tables. Hub and tag renames by the admin website re-index through
`SECURITY DEFINER` functions, so they need no extra grants either. The admin website
should record re-index and retry actions in `audit_log`, as it does for hubs.

## Setup

Environment variables (server only, never `NEXT_PUBLIC_`):

| Name | Purpose |
| --- | --- |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare account that runs Workers AI |
| `CLOUDFLARE_AI_TOKEN` | API token with Workers AI permissions only |
| `CRON_SECRET` | At least 32 random characters; Vercel Cron sends it to the index route (GET) |
| `SEARCH_ADMIN_SECRET` | At least 32 random characters, different from `CRON_SECRET`; the admin website's server sends it to run jobs now (POST). Optional |
| `SEARCH_SEMANTIC` | Optional; `off` forces keyword-only search |

Getting the Cloudflare values (free plan, no card):

1. Sign up at dash.cloudflare.com and open **AI > Workers AI**.
2. Copy the **Account ID** shown there into `CLOUDFLARE_ACCOUNT_ID`.
3. Choose **Use REST API > Create a Workers AI API Token** (or **My Profile > API
   Tokens > Create Token** with the template "Workers AI"), which grants
   `Workers AI: Read` and `Workers AI: Edit` on that account only. Put it in
   `CLOUDFLARE_AI_TOKEN`.
4. Use a separate token for Preview and for Production, so either can be revoked
   alone. They share the account's daily allowance.

After setting the variables in Vercel, re-run the deploy workflow (deploys are
prebuilt). After the migration reaches production, run `npm run search:index` once
with production values to embed the existing prompts; anything it does not finish
is picked up by searches and the daily cron.

`vercel.json` schedules the cron daily at 00:30 UTC (the most Vercel Hobby allows).
On Vercel Pro it can run every 10 minutes.
