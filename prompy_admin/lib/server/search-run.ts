import "server-only";

import { checkRunSettings, parseRunResponse, type RunResult } from "../search/run";

/** The longest the admin site waits for the main app (its route works for about 45 seconds). */
const TIMEOUT_MS = 55_000;

export const runNowConfigured = (): boolean => checkRunSettings(process.env).ok;

export type RunOutcome = { ok: true; result: RunResult } | { ok: false; reason: "not_set" | "failed" };

/**
 * Asks the main app to process the queue now. The secret goes only in the Authorization
 * header of this server-to-server call; it is never returned, logged or put in an error.
 */
export async function runQueueNow(fetchImpl: typeof fetch = fetch): Promise<RunOutcome> {
  const settings = checkRunSettings(process.env);
  if (!settings.ok) return { ok: false, reason: "not_set" };
  try {
    const response = await fetchImpl(settings.settings.url, {
      method: "POST",
      headers: { authorization: `Bearer ${settings.settings.secret}`, "content-type": "application/json" },
      body: "{}",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) return { ok: false, reason: "failed" };
    const result = parseRunResponse(await response.json());
    return result ? { ok: true, result } : { ok: false, reason: "failed" };
  } catch {
    return { ok: false, reason: "failed" };
  }
}
