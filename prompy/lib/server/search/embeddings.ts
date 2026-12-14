import "server-only";
import { EMBEDDING_DIMENSIONS, type EmbeddingModel } from "@/lib/search/config";

/**
 * Minimal client for Cloudflare Workers AI text embeddings. One function per
 * use: documents (prompt listings) and a single search query. No SDK, so
 * nothing beyond `fetch` is needed.
 *
 * Errors carry a short, safe reason (HTTP status or error type). They never
 * include the token, the request text or the response body, because the
 * reason is stored in job_outbox.last_error and written to logs.
 */

export type EmbeddingErrorKind = "timeout" | "network" | "http" | "invalid_response";

export class EmbeddingError extends Error {
  readonly kind: EmbeddingErrorKind;
  readonly status?: number;

  constructor(kind: EmbeddingErrorKind, status?: number) {
    super(status ? `embedding ${kind} ${status}` : `embedding ${kind}`);
    this.kind = kind;
    this.status = status;
  }
}

export type EmbeddingCredentials = { accountId: string; token: string };

export type EmbeddingClient = {
  embedDocuments(model: EmbeddingModel, texts: string[], timeoutMs: number): Promise<number[][]>;
  embedQuery(model: EmbeddingModel, text: string, timeoutMs: number): Promise<number[]>;
};

type Fetch = typeof fetch;

/** Request body for each model; the two models take different shapes. */
export function requestBody(
  model: EmbeddingModel,
  input: { kind: "documents" | "query"; texts: string[] },
): Record<string, unknown> {
  if (model.key === "qwen3-embedding-0.6b") {
    return input.kind === "query"
      ? { queries: input.texts, instruction: model.queryInstruction }
      : { documents: input.texts };
  }
  return { text: input.texts };
}

/**
 * Pulls the vectors out of a Workers AI response, accepting the REST
 * envelope ({ result: { data } }) or a bare { data }. Anything else, a wrong
 * count, a wrong length or a non-finite number, is an invalid response.
 */
export function parseVectors(body: unknown, expected: number): number[][] {
  const record = (value: unknown) =>
    value && typeof value === "object" ? (value as Record<string, unknown>) : null;
  const root = record(body);
  const result = record(root?.result) ?? root;
  const data = result?.data;
  if (!Array.isArray(data) || data.length !== expected) {
    throw new EmbeddingError("invalid_response");
  }
  return data.map((vector) => {
    if (
      !Array.isArray(vector) ||
      vector.length !== EMBEDDING_DIMENSIONS ||
      !vector.every((n) => typeof n === "number" && Number.isFinite(n))
    ) {
      throw new EmbeddingError("invalid_response");
    }
    return vector as number[];
  });
}

export function createEmbeddingClient(
  credentials: EmbeddingCredentials,
  fetchImpl: Fetch = fetch,
): EmbeddingClient {
  const base = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(credentials.accountId)}/ai/run/`;

  async function run(model: EmbeddingModel, body: Record<string, unknown>, expected: number, timeoutMs: number) {
    let response: Response;
    try {
      response = await fetchImpl(base + model.cloudflareId, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${credentials.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
        cache: "no-store",
      });
    } catch (error) {
      const name = (error as { name?: string })?.name;
      throw new EmbeddingError(name === "TimeoutError" || name === "AbortError" ? "timeout" : "network");
    }
    if (!response.ok) {
      // Drain the body so the connection can be reused; its text is not kept.
      await response.body?.cancel().catch(() => undefined);
      throw new EmbeddingError("http", response.status);
    }
    let json: unknown;
    try {
      json = await response.json();
    } catch {
      throw new EmbeddingError("invalid_response");
    }
    return parseVectors(json, expected);
  }

  return {
    embedDocuments(model, texts, timeoutMs) {
      if (!texts.length) return Promise.resolve([]);
      return run(model, requestBody(model, { kind: "documents", texts }), texts.length, timeoutMs);
    },
    async embedQuery(model, text, timeoutMs) {
      const [vector] = await run(model, requestBody(model, { kind: "query", texts: [text] }), 1, timeoutMs);
      return vector!;
    },
  };
}

/** pgvector's text form: "[0.1,0.2,...]". */
export const toVectorLiteral = (vector: readonly number[]) => `[${vector.join(",")}]`;
