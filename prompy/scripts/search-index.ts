// Embeds every queued prompt now: the first backfill after the migration, or
// a catch-up run. Usage: npm run search:index
// Needs DATABASE_URL, CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_AI_TOKEN.
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ quiet: true });

const { db } = await import("@/lib/db");
const { runSearchIndexJobs, searchIndexBacklog } = await import("@/lib/server/search/indexer");
const { semanticAvailability } = await import("@/lib/server/search/provider");
const { finishCronRun, startCronRun } = await import("@/lib/server/cron-run");
const { SEARCH_INDEX_JOB } = await import("@/lib/cron-run");

try {
  const availability = semanticAvailability();
  if (availability !== "ready") {
    console.error(
      availability === "disabled"
        ? "SEARCH_SEMANTIC is off, so nothing was embedded."
        : "CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_AI_TOKEN are not both set, so nothing was embedded.",
    );
    process.exitCode = 1;
  } else {
    let done = 0;
    let retried = 0;
    let gaveUp = 0;
    let claimed = 0;
    let budgetReached = false;
    const runId = await startCronRun(SEARCH_INDEX_JOB, "script");
    let backlog: Awaited<ReturnType<typeof searchIndexBacklog>>;
    try {
      for (;;) {
        const run = await runSearchIndexJobs(64, "script");
        done += run.done;
        retried += run.retried;
        gaveUp += run.failed;
        claimed += run.claimed;
        if (run.budgetReached) {
          budgetReached = true;
          console.log("Stopped: today's free embedding allowance is used up. The rest runs tomorrow.");
          break;
        }
        if (run.claimed === 0) break;
      }
      backlog = await searchIndexBacklog();
      await finishCronRun(runId, { claimed, done, retried, failed: gaveUp, budgetReached }, undefined, { pending: backlog.pending });
    } catch (error) {
      await finishCronRun(runId, null, error);
      throw error;
    }
    console.log(
      `Indexed ${done} prompts. ${retried} will be retried later; ${gaveUp} gave up in this run. ` +
        `Now waiting: ${backlog.pending}, given up in total: ${backlog.failed}.`,
    );
  }
} finally {
  await db.$disconnect();
}
