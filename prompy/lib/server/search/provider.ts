import "server-only";
import { serverEnv } from "@/lib/server/env";
import { createEmbeddingClient, type EmbeddingClient } from "./embeddings";

let testClient: EmbeddingClient | null | undefined;
let cached: EmbeddingClient | null = null;

/**
 * The embedding client, or null when meaning-based search is not set up
 * (keys missing). Database tests swap in a fake with `useEmbeddingClient`.
 */
export function embeddingClient(): EmbeddingClient | null {
  if (testClient !== undefined) return testClient;
  if (!serverEnv.cloudflareAi) return null;
  cached ??= createEmbeddingClient(serverEnv.cloudflareAi);
  return cached;
}

/** Tests only: replace the client (null = not configured, undefined = real one). */
export function useEmbeddingClient(client: EmbeddingClient | null | undefined) {
  testClient = client;
}

export type SemanticAvailability = "ready" | "not_configured" | "disabled";

export function semanticAvailability(): SemanticAvailability {
  if (serverEnv.semanticSearchDisabled && testClient === undefined) return "disabled";
  return embeddingClient() ? "ready" : "not_configured";
}
