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

The admin website reads model details from the view `search_index_status`: one row
per prompt and model, with `embedded_at`, `is_current`, `text_changed_at` and the
latest job's status, attempts, next run and last error. Grant it read access:

```sql
GRANT SELECT ON search_index_status TO prompy_admin_site;
```

The view runs with its owner's rights, so the admin role needs no access to the
underlying search tables. Hub and tag renames by the admin website re-index through
`SECURITY DEFINER` functions, so they need no extra grants either.

## Setup

Environment variables (server only, never `NEXT_PUBLIC_`):

| Name | Purpose |
| --- | --- |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare account that runs Workers AI |
| `CLOUDFLARE_AI_TOKEN` | API token with Workers AI permissions only |
| `CRON_SECRET` | At least 32 random characters; Vercel Cron sends it to the index route |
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
