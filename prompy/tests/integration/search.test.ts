// Hybrid search against a real database. Needs the hybrid_search migration and
// the seeded samples (npm run db:seed -- --samples --owner=<email>). Uses a fake
// embedding client, so no network calls and no Cloudflare keys are needed.
// Run on a Neon test branch: it publishes, unpublishes and renames rows, and
// puts everything back afterwards.
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ quiet: true });
process.env.SHOW_SAMPLE_CONTENT = "true";

const { db } = await import("@/lib/db");
const { parseBrowseParams } = await import("@/lib/discovery/query");
const { EMBEDDING_DIMENSIONS } = await import("@/lib/search/config");
const { useEmbeddingClient } = await import("@/lib/server/search/provider");
const { runSearchIndexJobs } = await import("@/lib/server/search/indexer");
const { resetQueryVectorState } = await import("@/lib/server/search/query-vector");
const { searchPublicPrompts } = await import("@/lib/server/search/hybrid");
const { addToWindow } = await import("@/lib/server/rate-limit");
const { reserveEmbeddingBudget } = await import("@/lib/server/search/rate-limit");
type EmbeddingClient = import("@/lib/server/search/embeddings").EmbeddingClient;
type EmbeddingModel = import("@/lib/search/config").EmbeddingModel;

/**
 * Bag-of-words vectors: texts sharing words point closer together. A large
 * shared component keeps every prompt above the similarity floor, so the
 * semantic leg returns all prompts and the filters must do the narrowing.
 */
function fakeVector(text: string): number[] {
  const vector = new Array<number>(EMBEDDING_DIMENSIONS).fill(0);
  vector[0] = 3;
  for (const word of text.toLowerCase().match(/[a-z]{3,}/g) ?? []) {
    let hash = 7;
    for (const char of word.slice(0, 6)) hash = (hash * 31 + char.charCodeAt(0)) % (EMBEDDING_DIMENSIONS - 1);
    vector[hash + 1]! += 1;
  }
  const norm = Math.hypot(...vector);
  return vector.map((n) => n / norm);
}

type Calls = { documents: Record<string, number>; queries: Record<string, number> };
function fakeClient(options: { failing?: string[]; onDocuments?: () => Promise<void> } = {}) {
  const calls: Calls = { documents: {}, queries: {} };
  const check = (model: EmbeddingModel) => {
    if (options.failing?.includes(model.key)) throw new Error("fake outage");
  };
  const client: EmbeddingClient = {
    async embedDocuments(model, texts) {
      calls.documents[model.key] = (calls.documents[model.key] ?? 0) + texts.length;
      check(model);
      await options.onDocuments?.();
      return texts.map(fakeVector);
    },
    async embedQuery(model, text) {
      calls.queries[model.key] = (calls.queries[model.key] ?? 0) + 1;
      check(model);
      return fakeVector(text);
    },
  };
  return { client, calls };
}

const query = (search: string) => parseBrowseParams(new URLSearchParams(search));
/** Start of today's UTC budget window, as the counter stores it. */
const sqlDay = () => new Date(Math.floor(Date.now() / 86_400_000) * 86_400_000).toISOString();
let userCounter = 0;
/** A fresh viewer per search, so per-user limits never interfere. */
const viewer = () => ({ userId: `search-test-${process.pid}-${++userCounter}` });
const search = (q: string, pageSize?: number) =>
  searchPublicPrompts(query(q), viewer(), { showSamples: true, pageSize });

async function drainAll() {
  for (let i = 0; i < 20; i++) {
    const run = await runSearchIndexJobs(64, "script");
    if (run.claimed === 0) return;
  }
}

before(async () => {
  // Start from a clean index so every test sees the same state.
  await db.$executeRaw`DELETE FROM "search_embedding"`;
  await db.$executeRaw`DELETE FROM "search_query_embedding"`;
  await db.$executeRaw`DELETE FROM "api_rate_limit" WHERE "key" LIKE 'search:%'`;
  await db.$executeRaw`DELETE FROM "job_outbox" WHERE "kind" = 'search.embed'`;
  await db.$executeRaw`SELECT "prompy_search_refresh"("id") FROM "prompt"`;
});

beforeEach(() => resetQueryVectorState());

after(async () => {
  useEmbeddingClient(undefined);
  await db.$disconnect();
});

describe("search index rows", () => {
  it("exist only for published public prompts", async () => {
    const [counts] = await db.$queryRaw<{ docs: bigint; published: bigint; stray: bigint }[]>`
      SELECT (SELECT count(*) FROM "search_document") AS "docs",
             (SELECT count(*) FROM "prompt" WHERE "visibility" = 'public' AND "status" = 'published') AS "published",
             (SELECT count(*) FROM "search_document" d JOIN "prompt" p ON p."id" = d."prompt_id"
               WHERE p."visibility" <> 'public' OR p."status" <> 'published') AS "stray"`;
    assert.ok(counts!.docs > BigInt(0));
    assert.equal(counts!.docs, counts!.published);
    assert.equal(counts!.stray, BigInt(0));
  });

  it("never contain prompt bodies, and only paid prompts carry their public preview", async () => {
    const [leaks] = await db.$queryRaw<{ bodies: bigint; free_previews: bigint }[]>`
      SELECT
        (SELECT count(*) FROM "search_document" d
           JOIN "prompt_revision_body" b ON b."revision_id" = d."revision_id"
          WHERE length(b."body") > 20 AND position(b."body" IN d."embed_text" || d."summary" || d."tag_text") > 0) AS "bodies",
        (SELECT count(*) FROM "search_document" WHERE "access" = 'free' AND "embed_text" LIKE '%Preview:%') AS "free_previews"`;
    assert.equal(leaks!.bodies, BigInt(0));
    assert.equal(leaks!.free_previews, BigInt(0));
    const [paid] = await db.$queryRaw<{ embed_text: string }[]>`
      SELECT "embed_text" FROM "search_document" WHERE "access" = 'paid' LIMIT 1`;
    assert.match(paid!.embed_text, /Preview: /);
  });

  it("follow unpublishing and republishing, with one queued job per prompt", async () => {
    const [prompt] = await db.$queryRaw<{ id: string }[]>`
      SELECT "prompt_id"::text AS "id" FROM "search_document" ORDER BY "prompt_id" LIMIT 1`;
    const id = prompt!.id;
    await db.$executeRaw`UPDATE "prompt" SET "status" = 'archived', "visibility" = 'private', "archived_at" = now() WHERE "id" = ${id}::uuid`;
    try {
      const gone = await db.$queryRaw<unknown[]>`SELECT 1 FROM "search_document" WHERE "prompt_id" = ${id}::uuid`;
      assert.equal(gone.length, 0);
    } finally {
      await db.$executeRaw`UPDATE "prompt" SET "status" = 'published', "visibility" = 'public', "archived_at" = NULL WHERE "id" = ${id}::uuid`;
    }
    await db.$executeRaw`SELECT "prompy_search_refresh"(${id}::uuid)`;
    const back = await db.$queryRaw<unknown[]>`SELECT 1 FROM "search_document" WHERE "prompt_id" = ${id}::uuid`;
    assert.equal(back.length, 1);
    const jobs = await db.$queryRaw<{ count: bigint }[]>`
      SELECT count(*) AS "count" FROM "job_outbox"
       WHERE "kind" = 'search.embed' AND "status" = 'pending' AND "payload" ->> 'promptId' = ${id}`;
    assert.equal(jobs[0]!.count, BigInt(1));
  });
});

describe("indexing", () => {
  it("embeds every prompt with both models and finishes the jobs", async () => {
    const { client, calls } = fakeClient();
    useEmbeddingClient(client);
    await drainAll();
    const [state] = await db.$queryRaw<{ docs: bigint; vectors: bigint; open: bigint }[]>`
      SELECT (SELECT count(*) FROM "search_document") AS "docs",
             (SELECT count(*) FROM "search_embedding") AS "vectors",
             (SELECT count(*) FROM "job_outbox" WHERE "kind" = 'search.embed' AND "status" <> 'done') AS "open"`;
    assert.equal(state!.vectors, state!.docs * BigInt(2));
    assert.equal(state!.open, BigInt(0));
    assert.ok((calls.documents["qwen3-embedding-0.6b"] ?? 0) > 0);
    assert.ok((calls.documents["bge-m3"] ?? 0) > 0);
    // Nothing left to do: a second run claims nothing.
    assert.equal((await runSearchIndexJobs(64, "script")).claimed, 0);
  });

  it("keeps going with one model when the other fails, and retries it later", async () => {
    const [prompt] = await db.$queryRaw<{ id: string }[]>`
      SELECT "prompt_id"::text AS "id" FROM "search_document" ORDER BY "prompt_id" DESC LIMIT 1`;
    await db.$executeRaw`DELETE FROM "search_embedding" WHERE "prompt_id" = ${prompt!.id}::uuid`;
    await db.$executeRaw`SELECT "prompy_search_refresh"(${prompt!.id}::uuid)`;
    useEmbeddingClient(fakeClient({ failing: ["qwen3-embedding-0.6b"] }).client);
    await runSearchIndexJobs(64, "script");
    const models = await db.$queryRaw<{ model: string }[]>`
      SELECT "model" FROM "search_embedding" WHERE "prompt_id" = ${prompt!.id}::uuid`;
    assert.deepEqual(models.map((row) => row.model), ["bge-m3"]);
    const [job] = await db.$queryRaw<{ status: string; last_error: string; delay: number }[]>`
      SELECT "status"::text AS "status", "last_error",
             extract(epoch FROM "run_after" - now())::int AS "delay"
        FROM "job_outbox" WHERE "kind" = 'search.embed' AND "payload" ->> 'promptId' = ${prompt!.id}
       ORDER BY "created_at" DESC LIMIT 1`;
    assert.equal(job!.status, "pending");
    assert.equal(job!.last_error, "embedding failed");
    assert.ok(job!.delay > 0);
    // Due again, with both models working, the job completes.
    await db.$executeRaw`UPDATE "job_outbox" SET "run_after" = now() WHERE "kind" = 'search.embed' AND "status" = 'pending'`;
    useEmbeddingClient(fakeClient().client);
    await drainAll();
    const after2 = await db.$queryRaw<unknown[]>`SELECT 1 FROM "search_embedding" WHERE "prompt_id" = ${prompt!.id}::uuid`;
    assert.equal(after2.length, 2);
  });

  it("never stores a vector for text that changed while it was being embedded", async () => {
    const [hub] = await db.$queryRaw<{ id: string; name: string }[]>`
      SELECT h."id"::text AS "id", h."name" FROM "hub" h
        JOIN "search_document" d ON d."hub_id" = h."id" LIMIT 1`;
    const affected = await db.$queryRaw<{ id: string }[]>`
      SELECT "prompt_id"::text AS "id" FROM "search_document" WHERE "hub_id" = ${hub!.id}::uuid`;
    const ids = affected.map((row) => row.id);
    await db.$executeRaw`DELETE FROM "search_embedding" WHERE "prompt_id" = ANY(${ids}::uuid[])`;
    await db.$executeRaw`SELECT "prompy_search_refresh"(id) FROM unnest(${ids}::uuid[]) AS id`;
    let renamed = false;
    useEmbeddingClient(
      fakeClient({
        onDocuments: async () => {
          if (renamed) return;
          renamed = true;
          // An admin renames the hub mid-flight: the search text changes.
          await db.$executeRaw`UPDATE "hub" SET "name" = ${`${hub!.name} (renamed)`} WHERE "id" = ${hub!.id}::uuid`;
        },
      }).client,
    );
    try {
      await runSearchIndexJobs(64, "script");
      const stale = await db.$queryRaw<{ count: bigint }[]>`
        SELECT count(*) AS "count" FROM "search_embedding" e
          JOIN "search_document" d ON d."prompt_id" = e."prompt_id"
         WHERE e."prompt_id" = ANY(${ids}::uuid[]) AND e."content_hash" <> d."content_hash"`;
      assert.equal(stale[0]!.count, BigInt(0));
      const pending = await db.$queryRaw<{ count: bigint }[]>`
        SELECT count(*) AS "count" FROM "job_outbox"
         WHERE "kind" = 'search.embed' AND "status" = 'pending' AND "payload" ->> 'promptId' = ANY(${ids})`;
      assert.equal(pending[0]!.count, BigInt(ids.length));
    } finally {
      await db.$executeRaw`UPDATE "hub" SET "name" = ${hub!.name} WHERE "id" = ${hub!.id}::uuid`;
      await db.$executeRaw`UPDATE "job_outbox" SET "run_after" = now() WHERE "kind" = 'search.embed' AND "status" = 'pending'`;
      useEmbeddingClient(fakeClient().client);
      await drainAll();
    }
  });
});

describe("hybrid search", () => {
  it("matches by meaning and keywords, with filters inside both legs", async () => {
    useEmbeddingClient(fakeClient().client);
    const page = await search("q=reconciliation");
    assert.equal(page.search.mode, "hybrid");
    assert.equal(page.search.fallbackReason, null);
    assert.ok(page.total > 0);

    const paid = await search("q=client brief&access=paid");
    assert.ok(paid.prompts.length > 0);
    assert.ok(paid.prompts.every((p) => p.access === "paid"));

    const cheap = await search("q=client brief&max_price=1");
    assert.ok(cheap.prompts.every((p) => p.access === "free"));

    const tool = await search("q=works with tags&tool=cursor");
    assert.equal(tool.total, 1);
    const hub = await search("q=works with tags&hub=students");
    assert.ok(hub.total > 0);
    assert.ok(hub.prompts.every((p) => p.hub?.slug === "students"));
  });

  it("never exposes which model answered or embedded a prompt", async () => {
    useEmbeddingClient(fakeClient({ failing: ["qwen3-embedding-0.6b"] }).client);
    const page = await search("q=study notes");
    assert.equal(page.search.mode, "hybrid");
    assert.doesNotMatch(JSON.stringify(page), /qwen|bge|embedding|cloudflare/i);
  });

  it("falls back to bge-m3 when Qwen3 fails, and to keywords when both fail", async () => {
    const qwenDown = fakeClient({ failing: ["qwen3-embedding-0.6b"] });
    useEmbeddingClient(qwenDown.client);
    assert.equal((await search("q=meeting summary")).search.mode, "hybrid");
    assert.equal(qwenDown.calls.queries["bge-m3"], 1);

    resetQueryVectorState();
    await db.$executeRaw`DELETE FROM "search_query_embedding"`;
    useEmbeddingClient(fakeClient({ failing: ["qwen3-embedding-0.6b", "bge-m3"] }).client);
    const down = await search("q=meeting summary");
    assert.equal(down.search.mode, "keyword");
    assert.equal(down.search.fallbackReason, "unavailable");

    useEmbeddingClient(null);
    const unset = await search("q=meeting summary");
    assert.equal(unset.search.fallbackReason, "not_configured");
  });

  it("reuses cached query vectors instead of calling the provider again", async () => {
    await db.$executeRaw`DELETE FROM "search_query_embedding"`;
    const first = fakeClient();
    useEmbeddingClient(first.client);
    await search("q=Cover Letter");
    resetQueryVectorState(); // forget the in-memory copy; the database copy remains
    const second = fakeClient();
    useEmbeddingClient(second.client);
    await search("q=cover letter");
    assert.equal(first.calls.queries["qwen3-embedding-0.6b"], 1);
    assert.equal(second.calls.queries["qwen3-embedding-0.6b"], undefined);
    const stored = await db.$queryRaw<{ query_hash: string }[]>`SELECT "query_hash" FROM "search_query_embedding"`;
    assert.ok(stored.every((row) => /^[0-9a-f]{64}$/.test(row.query_hash)));
  });

  it("pages through results without gaps or repeats and ignores foreign tokens", async () => {
    useEmbeddingClient(fakeClient().client);
    // Every fake document vector shares these label words, so all prompts match.
    const all = await search("q=works with tags", 100);
    assert.ok(all.total > 3);
    const seen: string[] = [];
    let page = await search("q=works with tags", 3);
    seen.push(...page.prompts.map((p) => p.id));
    for (let guard = 0; page.nextCursor && guard < 50; guard++) {
      page = await searchPublicPrompts(
        query(`q=works with tags&cursor=${page.nextCursor}`),
        viewer(),
        { showSamples: true, pageSize: 3 },
      );
      seen.push(...page.prompts.map((p) => p.id));
    }
    assert.deepEqual(seen, all.prompts.map((p) => p.id));
    assert.equal(new Set(seen).size, seen.length);

    const first = await search("q=works with tags", 3);
    const foreign = await searchPublicPrompts(
      query(`q=something else&cursor=${first.nextCursor}`),
      viewer(),
      { showSamples: true, pageSize: 3 },
    );
    assert.equal(foreign.hasPrevious, false);
  });

  it("limits semantic searches per user, then answers with keywords", async () => {
    useEmbeddingClient(fakeClient().client);
    const person = viewer();
    // Use up this minute's allowance at once (a loop of 30 real searches can
    // cross a minute boundary on a slow connection).
    await addToWindow(`search:semantic:${person.userId}`, 60, 30);
    const limited = await searchPublicPrompts(query("q=notes"), person, { showSamples: true });
    assert.equal(limited.search.mode, "keyword");
    assert.equal(limited.search.fallbackReason, "rate_limited");
    assert.ok(limited.total > 0);
  });
});

describe("rate limit counters", () => {
  it("count parallel requests exactly", async () => {
    const key = `search:test:${process.pid}`;
    const totals = await Promise.all(Array.from({ length: 20 }, () => addToWindow(key, 60)));
    assert.deepEqual([...totals].sort((a, b) => a - b), Array.from({ length: 20 }, (_, i) => i + 1));
  });
});

describe("review fixes", () => {
  const queueOne = async () => {
    const [doc] = await db.$queryRaw<{ id: string }[]>`
      SELECT "prompt_id"::text AS "id" FROM "search_document" ORDER BY "prompt_id" LIMIT 1`;
    await db.$executeRaw`SELECT "prompy_search_admin_reindex"(ARRAY[${doc!.id}::uuid], true)`;
    return doc!.id;
  };
  const jobOf = async (id: string) =>
    (
      await db.$queryRaw<{ status: string; attempts: number; last_error: string | null; due_in: number }[]>`
        SELECT "status"::text AS "status", "attempts", "last_error",
               extract(epoch FROM "run_after" - now())::int AS "due_in"
          FROM "job_outbox" WHERE "kind" = 'search.embed' AND "payload" ->> 'promptId' = ${id}
         ORDER BY "created_at" DESC LIMIT 1`
    )[0]!;

  it("never starts a provider call past the deadline, and puts the job back unchanged", async () => {
    const id = await queueOne();
    const { client, calls } = fakeClient();
    useEmbeddingClient(client);
    const run = await runSearchIndexJobs(64, "cron", { deadline: Date.now() + 6_000 });
    // 6 s leaves less than the finalizing reserve plus one batch: no calls.
    assert.equal(run.claimed, 0);
    assert.deepEqual(calls.documents, {});
    const run2 = await runSearchIndexJobs(64, "cron", { deadline: Date.now() + 8_500 });
    assert.ok(run2.claimed >= 1);
    const job = await jobOf(id);
    if (job.status === "pending") {
      assert.equal(job.attempts, 0); // released, not counted as a failure
      assert.ok(job.due_in <= 1);
    }
    await drainAll();
  });

  it("keeps a budget wait retryable even after earlier failures, and a real failure wins over it", async () => {
    const id = await queueOne();
    await db.$executeRaw`
      UPDATE "job_outbox" SET "attempts" = 7
       WHERE "kind" = 'search.embed' AND "status" = 'pending' AND "payload" ->> 'promptId' = ${id}`;
    const key = "search:embed-tokens";
    const window = sqlDay();
    await db.$executeRaw`
      INSERT INTO "api_rate_limit" ("key", "window_start", "count") VALUES (${key}, ${window}::timestamptz, 7000000)
      ON CONFLICT ("key") DO UPDATE SET "count" = 7000000, "window_start" = EXCLUDED."window_start"`;
    try {
      useEmbeddingClient(fakeClient().client);
      const run = await runSearchIndexJobs(64, "script");
      assert.equal(run.budgetReached, true);
      const waiting = await jobOf(id);
      assert.equal(waiting.status, "pending");
      assert.equal(waiting.attempts, 7);
      assert.equal(waiting.last_error, "daily free allowance reached");
      assert.ok(waiting.due_in > 0);

      // Qwen3 fails, then bge-m3 hits the budget: the job backs off as a failure.
      await db.$executeRaw`UPDATE "job_outbox" SET "run_after" = now(), "attempts" = 0
        WHERE "kind" = 'search.embed' AND "status" = 'pending' AND "payload" ->> 'promptId' = ${id}`;
      await db.$executeRaw`UPDATE "api_rate_limit" SET "count" = 0 WHERE "key" = ${key}`;
      let first = true;
      const failing = fakeClient({ failing: ["qwen3-embedding-0.6b"] });
      useEmbeddingClient({
        embedQuery: failing.client.embedQuery,
        async embedDocuments(model, texts, timeout) {
          if (model.key === "qwen3-embedding-0.6b" && first) {
            first = false;
            await db.$executeRaw`UPDATE "api_rate_limit" SET "count" = 7000000 WHERE "key" = ${key}`;
          }
          return failing.client.embedDocuments(model, texts, timeout);
        },
      });
      await runSearchIndexJobs(64, "script");
      const failed = await jobOf(id);
      assert.equal(failed.status, "pending");
      assert.equal(failed.attempts, 1);
      assert.equal(failed.last_error, "embedding failed");
    } finally {
      await db.$executeRaw`UPDATE "api_rate_limit" SET "count" = 0 WHERE "key" = ${key}`;
      await db.$executeRaw`UPDATE "job_outbox" SET "run_after" = now() WHERE "kind" = 'search.embed' AND "status" = 'pending'`;
      useEmbeddingClient(fakeClient().client);
      await drainAll();
    }
  });

  it("reserves the daily budget atomically and never past the limit", async () => {
    const key = "search:embed-tokens";
    await db.$executeRaw`UPDATE "api_rate_limit" SET "count" = 0 WHERE "key" = ${key}`;
    const before = await db.$queryRaw<{ count: number }[]>`SELECT "count" FROM "api_rate_limit" WHERE "key" = ${key}`;
    const base = Number(before[0]?.count ?? 0);
    const limit = base + 1000;
    const results = await Promise.all(Array.from({ length: 30 }, () => reserveEmbeddingBudget(100, limit)));
    assert.equal(results.filter(Boolean).length, 10);
    const [after] = await db.$queryRaw<{ count: number }[]>`SELECT "count" FROM "api_rate_limit" WHERE "key" = ${key}`;
    assert.equal(Number(after!.count), base + 1000);
    assert.equal(await reserveEmbeddingBudget(5000, 4000), false);
    await db.$executeRaw`UPDATE "api_rate_limit" SET "count" = 0 WHERE "key" = ${key}`;
  });

  it("ignores outdated vectors in search and counts their prompts as not yet indexed", async () => {
    useEmbeddingClient(fakeClient().client);
    await drainAll();
    const [doc] = await db.$queryRaw<{ id: string; slug: string; hub_id: string; hub: string }[]>`
      SELECT d."prompt_id"::text AS "id", p."slug", h."id"::text AS "hub_id", h."name" AS "hub"
        FROM "search_document" d JOIN "prompt" p ON p."id" = d."prompt_id" JOIN "hub" h ON h."id" = d."hub_id"
       ORDER BY d."prompt_id" LIMIT 1`;
    const before = await search("q=works with tags", 100);
    assert.ok(before.prompts.some((p) => p.id === doc!.id));
    assert.equal(before.search.unindexed, 0);
    await db.$executeRaw`UPDATE "hub" SET "name" = ${`${doc!.hub} renamed`} WHERE "id" = ${doc!.hub_id}::uuid`;
    try {
      // Keyword-matching prompts of that hub now lack a current vector.
      const hubSearch = await search(`q=${encodeURIComponent(doc!.hub)}`, 100);
      assert.equal(hubSearch.search.mode, "hybrid");
      assert.ok(hubSearch.search.unindexed > 0);
      const [stale] = await db.$queryRaw<{ count: bigint }[]>`
        SELECT count(*) AS "count" FROM "search_embedding" e JOIN "search_document" d USING ("prompt_id")
         WHERE d."hub_id" = ${doc!.hub_id}::uuid AND e."content_hash" <> d."content_hash"`;
      assert.ok(stale!.count > BigInt(0));
    } finally {
      await db.$executeRaw`UPDATE "hub" SET "name" = ${doc!.hub} WHERE "id" = ${doc!.hub_id}::uuid`;
      await drainAll();
    }
  });

  it("never embeds a leftover search row of a prompt that is no longer public", async () => {
    const [doc] = await db.$queryRaw<{ id: string }[]>`
      SELECT "prompt_id"::text AS "id" FROM "search_document" ORDER BY "prompt_id" DESC LIMIT 1`;
    const id = doc!.id;
    await db.$executeRaw`DELETE FROM "search_embedding" WHERE "prompt_id" = ${id}::uuid`;
    await db.$executeRaw`SELECT "prompy_search_refresh"(${id}::uuid)`;
    // Simulate the race: unpublish without the trigger, leaving the row behind.
    await db.$executeRaw`ALTER TABLE "prompt" DISABLE TRIGGER USER`;
    try {
      await db.$executeRaw`UPDATE "prompt" SET "status" = 'archived', "visibility" = 'private', "archived_at" = now() WHERE "id" = ${id}::uuid`;
    } finally {
      await db.$executeRaw`ALTER TABLE "prompt" ENABLE TRIGGER USER`;
    }
    try {
      const { client, calls } = fakeClient();
      useEmbeddingClient(client);
      await drainAll();
      assert.deepEqual(calls.documents, {});
      const left = await db.$queryRaw<unknown[]>`SELECT 1 FROM "search_document" WHERE "prompt_id" = ${id}::uuid`;
      assert.equal(left.length, 0);
    } finally {
      await db.$executeRaw`UPDATE "prompt" SET "status" = 'published', "visibility" = 'public', "archived_at" = NULL WHERE "id" = ${id}::uuid`;
      await drainAll();
    }
  });

  it("puts pg_temp last in every SECURITY DEFINER search function", async () => {
    const rows = await db.$queryRaw<{ proname: string; config: string[] | null }[]>`
      SELECT "proname", "proconfig" AS "config" FROM pg_proc
       WHERE "prosecdef" AND "proname" LIKE 'prompy_search%'`;
    assert.ok(rows.length >= 5);
    for (const row of rows) {
      assert.ok(row.config?.includes("search_path=public, pg_temp"), `${row.proname}: ${row.config}`);
    }
  });
});

describe("admin tools", () => {
  it("log every embedding attempt with its model and outcome, without prompt text", async () => {
    await db.$executeRaw`DELETE FROM "search_embed_event"`;
    const queued = await db.$queryRaw<{ n: number }[]>`SELECT "prompy_search_admin_reindex"(NULL, true) AS "n"`;
    const [docs] = await db.$queryRaw<{ count: bigint }[]>`SELECT count(*) AS "count" FROM "search_document"`;
    assert.equal(BigInt(queued[0]!.n), docs!.count);
    useEmbeddingClient(fakeClient({ failing: ["bge-m3"] }).client);
    await runSearchIndexJobs(64, "admin");
    const log = await db.$queryRaw<{ model: string; outcome: string; error: string | null; run_source: string; slug: string | null; tokens: number }[]>`
      SELECT "model", "outcome", "error", "run_source", "slug", "tokens" FROM "search_embedding_log"`;
    assert.equal(BigInt(log.length), docs!.count * BigInt(2));
    assert.ok(log.every((row) => row.run_source === "admin" && row.slug));
    assert.ok(log.filter((row) => row.model === "qwen3-embedding-0.6b").every((row) => row.outcome === "embedded" && row.tokens > 0));
    assert.ok(log.filter((row) => row.model === "bge-m3").every((row) => row.outcome === "failed" && row.error === "embedding failed"));
    const [columns] = await db.$queryRaw<{ names: string }[]>`
      SELECT string_agg("column_name", ',') AS "names" FROM information_schema.columns
       WHERE "table_name" IN ('search_embed_event', 'search_embedding_log', 'search_embedding_jobs')`;
    assert.doesNotMatch(columns!.names, /embed_text|embedding,|body|summary/);
  });

  it("show every job and retry failed ones on request", async () => {
    // Exhaust the bge-m3 failures so jobs end up failed.
    await db.$executeRaw`
      UPDATE "job_outbox" SET "status" = 'failed', "attempts" = 8
       WHERE "kind" = 'search.embed' AND "status" = 'pending'`;
    const jobs = await db.$queryRaw<{ status: string; slug: string | null }[]>`
      SELECT "status"::text AS "status", "slug" FROM "search_embedding_jobs" WHERE "status" = 'failed'`;
    assert.ok(jobs.length > 0);
    assert.ok(jobs.every((job) => job.slug));
    const retried = await db.$queryRaw<{ n: number }[]>`SELECT "prompy_search_admin_retry_failed"() AS "n"`;
    assert.equal(retried[0]!.n, jobs.length);
    // Running it again finds nothing new: the prompts already have waiting jobs.
    const again = await db.$queryRaw<{ n: number }[]>`SELECT "prompy_search_admin_retry_failed"() AS "n"`;
    assert.equal(again[0]!.n, 0);
    useEmbeddingClient(fakeClient().client);
    await drainAll();
    const [open] = await db.$queryRaw<{ count: bigint }[]>`
      SELECT count(*) AS "count" FROM "search_embedding_jobs" WHERE "status" IN ('pending', 'running')`;
    assert.equal(open!.count, BigInt(0));
  });

  it("re-index one prompt without touching current vectors unless forced", async () => {
    const [doc] = await db.$queryRaw<{ id: string }[]>`SELECT "prompt_id"::text AS "id" FROM "search_document" LIMIT 1`;
    const soft = await db.$queryRaw<{ n: number }[]>`SELECT "prompy_search_admin_reindex"(ARRAY[${doc!.id}::uuid], false) AS "n"`;
    assert.equal(soft[0]!.n, 0); // both vectors are current: nothing to do
    const forced = await db.$queryRaw<{ n: number }[]>`SELECT "prompy_search_admin_reindex"(ARRAY[${doc!.id}::uuid], true) AS "n"`;
    assert.equal(forced[0]!.n, 1);
    await drainAll();
  });

  it("keep the admin functions away from other roles by default", async () => {
    const rows = await db.$queryRaw<{ proname: string; public: boolean }[]>`
      SELECT p."proname", has_function_privilege('public', p."oid", 'EXECUTE') AS "public"
        FROM pg_proc p WHERE p."proname" LIKE 'prompy_search_admin_%'`;
    assert.equal(rows.length, 2);
    assert.ok(rows.every((row) => !row.public));
  });
});

describe("admin view", () => {
  it("lists each prompt once per model with its state", async () => {
    const rows = await db.$queryRaw<{ model: string; is_current: boolean }[]>`
      SELECT "model", "is_current" FROM "search_index_status"`;
    const docs = await db.$queryRaw<{ count: bigint }[]>`SELECT count(*) AS "count" FROM "search_document"`;
    assert.equal(BigInt(rows.length), docs[0]!.count * BigInt(2));
    assert.deepEqual([...new Set(rows.map((row) => row.model))].sort(), ["bge-m3", "qwen3-embedding-0.6b"]);
  });
});
