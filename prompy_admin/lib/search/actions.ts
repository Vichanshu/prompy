/** Form schemas for the search actions. Pure. */
import { z } from "zod";

const promptId = z.uuid();
/** One prompt, or every indexed prompt. */
const target = z.union([promptId, z.literal("all")]);

/** Re-index one prompt without dropping anything (no fresh code needed). */
export const reindexOneSchema = z.strictObject({ target: promptId });
/** Force (drop and re-embed) or re-index everything: spends the daily budget, so it needs a fresh code. */
export const reindexBulkSchema = z.strictObject({ target, force: z.enum(["yes", "no"]), confirm: z.literal("yes") });
export const retrySchema = z.strictObject({ confirm: z.literal("yes") });
export const runNowSchema = z.strictObject({});

/** The counts a finished run puts in the redirect, read back and bounded; anything else is ignored. */
export function parseRunQuery(params: Record<string, string | string[] | undefined>) {
  const n = (key: string) => {
    const raw = Array.isArray(params[key]) ? params[key]?.[0] : params[key];
    const value = Number(raw);
    return raw !== undefined && /^\d{1,7}$/.test(String(raw)) ? value : null;
  };
  const [claimed, done, retried, failed, pending] = [n("claimed"), n("done"), n("retried"), n("failed"), n("pending")];
  if ([claimed, done, retried, failed].some((v) => v === null)) return null;
  return { claimed: claimed!, done: done!, retried: retried!, failed: failed!, pending: pending ?? 0, budgetReached: params.budget === "1" };
}
