import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { EMBEDDING_DIMENSIONS, EMBEDDING_MODELS, MAX_SEARCH_RESULTS } from "@/lib/search/config";
import { decodeSearchCursor, encodeSearchCursor, searchFingerprint } from "@/lib/search/cursor";
import { reciprocalRankFusion } from "@/lib/search/fusion";
import { searchModeText, unindexedText } from "@/lib/search/messages";
import { cleanQuery, estimateTokens } from "@/lib/search/text";
import {
  createEmbeddingClient,
  EmbeddingError,
  parseVectors,
  requestBody,
  toVectorLiteral,
} from "@/lib/server/search/embeddings";
import { retryDelayMinutes } from "@/lib/server/search/indexer";
import { bearerMatches } from "@/lib/server/search/route-auth";

const [qwen, bge] = EMBEDDING_MODELS;
const item = (id: string, starCount = 0) => ({ id, starCount });
const fuse = (keyword: string[], semantic: string[], limit = 50) =>
  reciprocalRankFusion(
    { keyword: keyword.map((id) => item(id)), semantic: semantic.map((id) => item(id)) },
    { k: 60, weights: { keyword: 1, semantic: 1 }, limit },
  );

describe("reciprocal rank fusion", () => {
  it("ranks items found by both retrievers above items found by one", () => {
    const fused = fuse(["a", "b", "c"], ["c", "d", "a"]);
    assert.deepEqual(fused.map((f) => f.id), ["a", "c", "b", "d"]);
    assert.equal(fused[0]!.keywordRank, 1);
    assert.equal(fused[0]!.semanticRank, 3);
    assert.ok(Math.abs(fused[0]!.score - (1 / 61 + 1 / 63)) < 1e-12);
  });

  it("uses only ranks, so one leg alone keeps its order", () => {
    assert.deepEqual(fuse(["x", "y", "z"], []).map((f) => f.id), ["x", "y", "z"]);
    assert.deepEqual(fuse([], ["z", "y"]).map((f) => f.id), ["z", "y"]);
  });

  it("breaks exact ties by keyword rank, then stars, then id", () => {
    // "a" is 1st by keyword, "b" 1st by meaning: equal scores; keyword wins.
    assert.deepEqual(fuse(["a"], ["b"]).map((f) => f.id), ["a", "b"]);
    const tie = reciprocalRankFusion(
      { keyword: [], semantic: [] },
      { k: 60, weights: { keyword: 1, semantic: 1 }, limit: 5 },
    );
    assert.deepEqual(tie, []);
    const stars = reciprocalRankFusion(
      { keyword: [item("p", 1)], semantic: [item("q", 9)] },
      { k: 60, weights: { keyword: 0, semantic: 0 }, limit: 5 },
    );
    assert.deepEqual(stars.map((f) => f.id), ["p", "q"]);
  });

  it("applies weights and counts repeated ids once", () => {
    const fused = reciprocalRankFusion(
      { keyword: [item("a"), item("a"), item("b")], semantic: [item("b")] },
      { k: 60, weights: { keyword: 1, semantic: 2 }, limit: 5 },
    );
    assert.deepEqual(fused.map((f) => f.id), ["b", "a"]);
    assert.equal(fused.find((f) => f.id === "b")!.keywordRank, 2);
  });

  it("caps the result list", () => {
    const many = Array.from({ length: 300 }, (_, i) => `id${i}`);
    assert.equal(fuse(many, many, MAX_SEARCH_RESULTS).length, MAX_SEARCH_RESULTS);
  });
});

describe("search page tokens", () => {
  const fingerprint = searchFingerprint({ q: "Cover letter", sort: "relevance", filters: { hub: "work" } });

  it("round-trips and identifies the search", () => {
    const token = encodeSearchCursor({ mode: "hybrid", offset: 48, fingerprint });
    assert.deepEqual(decodeSearchCursor(token), { mode: "hybrid", offset: 48, fingerprint });
    // Case does not change the search; filters, sort and order of keys do or do not as expected.
    assert.equal(searchFingerprint({ q: "cover LETTER", sort: "relevance", filters: { hub: "work" } }), fingerprint);
    assert.equal(
      searchFingerprint({ q: "x", sort: "newest", filters: { a: 1, b: 2 } }),
      searchFingerprint({ q: "x", sort: "newest", filters: { b: 2, a: 1, q: "ignored" } }),
    );
    assert.notEqual(searchFingerprint({ q: "Cover letter", sort: "stars", filters: { hub: "work" } }), fingerprint);
    assert.notEqual(searchFingerprint({ q: "Cover letter", sort: "relevance", filters: {} }), fingerprint);
  });

  it("rejects anything malformed or out of range", () => {
    const bad = [
      undefined,
      "",
      "s1.h.0.0a1b2c3d", // page 1 has no token
      `s1.h.${MAX_SEARCH_RESULTS}.0a1b2c3d`,
      "s1.x.24.0a1b2c3d",
      "s1.h.24.0A1B2C3D",
      "s1.h.24.0a1b2c3",
      "s1.h.-24.0a1b2c3d",
      "s2.h.24.0a1b2c3d",
      "s1.h.24.0a1b2c3d.extra",
      "x".repeat(500),
    ];
    for (const value of bad) assert.equal(decodeSearchCursor(value), null, String(value));
  });
});

describe("query text", () => {
  it("normalises, strips control characters and caps length", () => {
    assert.equal(cleanQuery("ｃｏｄｅ\treview\n\n", 100), "code review");
    assert.equal(cleanQuery("a".repeat(150), 100).length, 100);
    assert.equal(cleanQuery("\u0007​", 100), "");
  });

  it("overestimates tokens rather than underestimating", () => {
    assert.ok(estimateTokens("hello world") >= 3);
    assert.ok(estimateTokens("x".repeat(2000)) >= 600);
  });
});

describe("search messages", () => {
  it("say plainly how a search was answered, never which model", () => {
    const base = { unindexed: 0, capped: false };
    const texts = [
      searchModeText({ ...base, mode: "hybrid", fallbackReason: null }),
      searchModeText({ ...base, mode: "keyword", fallbackReason: "not_configured" }),
      searchModeText({ ...base, mode: "keyword", fallbackReason: "disabled" }),
      searchModeText({ ...base, mode: "keyword", fallbackReason: "unavailable" }),
      searchModeText({ ...base, mode: "keyword", fallbackReason: "rate_limited" }),
    ];
    assert.match(texts[0]!, /meaning and keywords/);
    for (const text of texts.slice(1)) assert.match(text, /^Keyword search only/);
    for (const text of texts) assert.doesNotMatch(text, /qwen|bge|cloudflare|model/i);
    assert.equal(unindexedText({ ...base, mode: "keyword", fallbackReason: "unavailable", unindexed: 3 }), null);
    assert.match(unindexedText({ ...base, mode: "hybrid", fallbackReason: null, unindexed: 1 })!, /^1 of these matches is found by its words only/);
  });
});

describe("embedding client", () => {
  const vector = (seed: number) => Array.from({ length: EMBEDDING_DIMENSIONS }, (_, i) => Math.sin(seed + i));
  const credentials = { accountId: "acct", token: "secret-token-value" };

  it("sends each model its own request shape", () => {
    assert.deepEqual(requestBody(qwen, { kind: "documents", texts: ["a"] }), { documents: ["a"] });
    assert.deepEqual(requestBody(qwen, { kind: "query", texts: ["q"] }), {
      queries: ["q"],
      instruction: qwen.queryInstruction,
    });
    assert.deepEqual(requestBody(bge, { kind: "query", texts: ["q"] }), { text: ["q"] });
  });

  it("accepts the REST envelope and a bare response, and checks every vector", () => {
    assert.equal(parseVectors({ result: { data: [vector(1)], shape: [1, 1024] }, success: true }, 1).length, 1);
    assert.equal(parseVectors({ data: [vector(1), vector(2)] }, 2).length, 2);
    const invalid = [
      null,
      { result: {} },
      { result: { data: [vector(1)] } }, // wrong count for 2
      { data: [[1, 2, 3], vector(2)] },
      { data: [vector(1).map((n, i) => (i === 5 ? Number.NaN : n)), vector(2)] },
    ];
    for (const body of invalid) {
      assert.throws(() => parseVectors(body, 2), (error: unknown) => error instanceof EmbeddingError);
    }
  });

  it("calls the model's endpoint with the token and returns vectors", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const client = createEmbeddingClient(credentials, async (url, init) => {
      calls.push({ url: String(url), init: init! });
      return Response.json({ result: { data: [vector(3)] }, success: true });
    });
    const result = await client.embedQuery(qwen, "find a prompt", 1000);
    assert.equal(result.length, EMBEDDING_DIMENSIONS);
    assert.equal(
      calls[0]!.url,
      "https://api.cloudflare.com/client/v4/accounts/acct/ai/run/@cf/qwen/qwen3-embedding-0.6b",
    );
    assert.equal((calls[0]!.init.headers as Record<string, string>).Authorization, "Bearer secret-token-value");
  });

  it("reports failures without the token or the response text", async () => {
    const failing = createEmbeddingClient(credentials, async () =>
      new Response("upstream said secret-token-value", { status: 429 }),
    );
    await assert.rejects(failing.embedDocuments(bge, ["text"], 1000), (error: unknown) => {
      assert.ok(error instanceof EmbeddingError);
      assert.equal(error.kind, "http");
      assert.equal(error.status, 429);
      assert.doesNotMatch(error.message, /secret|upstream/);
      return true;
    });

    const slow = createEmbeddingClient(credentials, (_url, init) =>
      new Promise((_resolve, reject) =>
        init!.signal!.addEventListener("abort", () => reject(init!.signal!.reason)),
      ),
    );
    await assert.rejects(slow.embedQuery(qwen, "q", 20), (error: unknown) => {
      assert.ok(error instanceof EmbeddingError);
      assert.equal(error.kind, "timeout");
      return true;
    });

    const garbled = createEmbeddingClient(credentials, async () => new Response("not json"));
    await assert.rejects(garbled.embedQuery(qwen, "q", 1000), /invalid_response/);
    assert.deepEqual(await failing.embedDocuments(bge, [], 1000), []);
  });

  it("writes pgvector literals", () => {
    assert.equal(toVectorLiteral([0.5, -1, 2]), "[0.5,-1,2]");
  });
});

describe("indexing retries", () => {
  it("back off exponentially, then hourly", () => {
    assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8].map(retryDelayMinutes), [1, 2, 4, 8, 16, 60, 60, 60]);
  });
});

describe("internal route secrets", () => {
  it("accept only the exact bearer secret, and never a short or missing one", () => {
    const secret = "a".repeat(40);
    assert.equal(bearerMatches(`Bearer ${secret}`, secret), true);
    assert.equal(bearerMatches(null, secret), false);
    assert.equal(bearerMatches(secret, secret), false);
    assert.equal(bearerMatches(`Bearer ${secret} `, secret), false);
    assert.equal(bearerMatches(`Bearer ${"c".repeat(40)}`, secret), false);
    assert.equal(bearerMatches("Bearer ", undefined), false);
    assert.equal(bearerMatches(`Bearer ${"a".repeat(31)}`, "a".repeat(31)), false);
  });
});
