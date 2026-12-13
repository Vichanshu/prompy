import type { MissingField } from "./types";

export type ActionResult =
  | { ok: true }
  | { ok: false; message: string; missing?: MissingField[]; signedOut?: boolean };

async function send(url: string, init: RequestInit): Promise<{ response: Response; data: Record<string, unknown> } | null> {
  try {
    const response = await fetch(url, { ...init, cache: "no-store" });
    const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    return { response, data };
  } catch {
    return null;
  }
}

function failure(sent: Awaited<ReturnType<typeof send>>, fallback: string): ActionResult {
  if (!sent) return { ok: false, message: "Could not confirm the result. Refresh the library before trying again." };
  const { response, data } = sent;
  if (response.status === 401) return { ok: false, message: "You were signed out. Sign in again, then retry.", signedOut: true };
  return {
    ok: false,
    message: typeof data.error === "string" ? data.error : fallback,
    missing: Array.isArray(data.missing) ? (data.missing as MissingField[]) : undefined,
  };
}

/** Browser side of DELETE /api/me/prompts/:id. A prompt already gone counts as deleted. */
export async function deleteOwnPrompt(id: string): Promise<ActionResult> {
  const sent = await send(`/api/me/prompts/${encodeURIComponent(id)}`, { method: "DELETE" });
  if (sent?.response.ok || sent?.response.status === 404) return { ok: true };
  return failure(sent, "Could not delete this prompt. Try again.");
}

/** Browser side of POST /api/me/prompts/:id/visibility. */
export async function setPromptVisibility(id: string, visibility: "private" | "public"): Promise<ActionResult> {
  const sent = await send(`/api/me/prompts/${encodeURIComponent(id)}/visibility`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ visibility }),
  });
  if (sent?.response.ok) return { ok: true };
  return failure(sent, "Could not update this prompt. Try again.");
}
