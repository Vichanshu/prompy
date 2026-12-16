"use server";

import { redirect } from "next/navigation";

import { LIMITS_RUN_NOW } from "@/lib/auth/policy";
import { reindexBulkSchema, reindexOneSchema, retrySchema, runNowSchema } from "@/lib/search/actions";
import { SEARCH_ERRORS, shouldRunAgain } from "@/lib/search/run";
import { ActionError } from "@/lib/server/action-core";
import { adminFormAction, finish } from "@/lib/server/admin-action";
import { withinLimit } from "@/lib/server/auth/rate-limit";
import { logRun, reindex, retryFailed } from "@/lib/server/search";
import { runQueueNow } from "@/lib/server/search-run";

/**
 * Search operations. Re-indexing one prompt, retrying failed jobs and run now need the
 * admin role; re-indexing everything or dropping and re-embedding also needs a fresh
 * emailed code, because it can spend a large part of the day's embedding budget. All go
 * through adminFormAction. The secret for run now is read on the server only.
 */
const reindexOne = adminFormAction({
  permission: "search.operate",
  schema: reindexOneSchema,
  handler: ({ target }, actor) => reindex(actor.prompyUserId, [target], false),
});

const reindexBulk = adminFormAction({
  permission: "search.force",
  schema: reindexBulkSchema,
  handler: ({ target, force }, actor) => reindex(actor.prompyUserId, target === "all" ? null : [target], force === "yes"),
});

const retry = adminFormAction({
  permission: "search.operate",
  schema: retrySchema,
  handler: (_input, actor) => retryFailed(actor.prompyUserId),
});

const run = adminFormAction({
  permission: "search.operate",
  schema: runNowSchema,
  async handler(_input, actor) {
    if (!(await withinLimit("search-run", actor.adminUserId, LIMITS_RUN_NOW))) throw new ActionError("search_run_limited", SEARCH_ERRORS.search_run_limited);
    const outcome = await runQueueNow();
    if (!outcome.ok) throw new ActionError(outcome.reason === "not_set" ? "search_run_not_set" : "search_run_failed", SEARCH_ERRORS[outcome.reason === "not_set" ? "search_run_not_set" : "search_run_failed"]);
    await logRun(actor.prompyUserId, outcome.result);
    return outcome.result;
  },
});

const UUID = /^[0-9a-f-]{36}$/i;
const back = (formData: FormData, fallback: string) => {
  const to = formData.get("back");
  return typeof to === "string" && /^\/(search|prompts\/[0-9a-f-]{36})(\?[\w=&.%-]*)?$/i.test(to) ? to : fallback;
};

export async function reindexOneAction(formData: FormData): Promise<void> {
  const target = formData.get("target");
  const page = back(formData, typeof target === "string" && UUID.test(target) ? `/prompts/${target}` : "/search");
  finish(await reindexOne(formData), page, "reindexed");
}
export async function reindexBulkAction(formData: FormData): Promise<void> {
  const target = formData.get("target");
  const next = `/search/reindex?target=${typeof target === "string" && (target === "all" || UUID.test(target)) ? target : "all"}`;
  const result = await reindexBulk(formData);
  if (result.ok) redirect("/search?tab=jobs&notice=reindexed");
  finish(result, next, "reindexed");
}
export async function retryAction(formData: FormData): Promise<void> {
  finish(await retry(formData), "/search?tab=jobs", "retried");
}
export async function runNowAction(formData: FormData): Promise<void> {
  const result = await run(formData);
  if (result.ok) {
    const r = result.data;
    const query = new URLSearchParams({ tab: "jobs", notice: "ran", claimed: String(r.claimed), done: String(r.done), retried: String(r.retried), failed: String(r.failed), pending: String(r.pending), again: shouldRunAgain(r) ? "1" : "0" });
    if (r.budgetReached) query.set("budget", "1");
    redirect(`/search?${query.toString()}`);
  }
  finish(result, "/search?tab=jobs", "ran");
}
