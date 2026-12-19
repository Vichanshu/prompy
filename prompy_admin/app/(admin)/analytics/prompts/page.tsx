import type { Metadata } from "next";

import { LoadFailed, Metric, NotAvailable } from "@/components/analytics/metric";
import { TrafficPage, type SearchParams } from "@/components/analytics/page-frame";
import { PromptRanking } from "@/components/analytics/prompt-ranking";
import { Breakdown, CountMetric, Trend } from "@/components/analytics/traffic";
import { DEFINITIONS } from "@/lib/analytics/definitions";
import { breakdown, rate, series, sum } from "@/lib/analytics/totals";
import { load } from "@/lib/server/analytics";
import { publicPrompts } from "@/lib/server/traffic";

export const metadata: Metadata = { title: "Prompt performance" };

const METRICS = ["prompt_views", "prompt_copies", "stars_added", "stars_removed", "prompt_viewers", "prompt_viewers_copied",
  "prompt_viewers_starred", "library_actions"];
const ACTION: Record<string, string> = { created: "Created", copied: "Copied", deleted: "Deleted" };

export default function PromptsAnalyticsPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <TrafficPage path="/analytics/prompts" title="Prompt performance" searchParams={searchParams} metrics={METRICS}>
      {async (rows, range) => {
        const ids = [...new Set(rows.filter((r) => r.dimension === "prompt").map((r) => r.label))];
        const names = await load("prompt titles", () => publicPrompts(ids));
        const total = (metric: string) => sum(series(rows, range, metric));
        const viewers = total("prompt_viewers");
        const copy = rate(total("prompt_viewers_copied"), viewers);
        const star = rate(total("prompt_viewers_starred"), viewers);
        return (
          <>
            <p className="muted">Other people&apos;s use only: what a creator does with their own prompt is left out. Only prompts that are public now are named.</p>
            <div className="tiles">
              <CountMetric label="Prompt views" rows={rows} range={range} metric="prompt_views" definition={DEFINITIONS.promptViews} />
              <CountMetric label="Prompt copies" rows={rows} range={range} metric="prompt_copies" definition={DEFINITIONS.copies} />
              <CountMetric label="Stars added" rows={rows} range={range} metric="stars_added" definition={DEFINITIONS.starEvents} />
              <CountMetric label="Stars removed" rows={rows} range={range} metric="stars_removed" definition={DEFINITIONS.starEvents} />
              <Metric label="Views that led to a copy" value={copy?.value ?? null} note={copy?.note ?? "No signed-in view counted"} definition={DEFINITIONS.viewToCopy} />
              <Metric label="Views that led to a star" value={star?.value ?? null} note={star?.note ?? "No signed-in view counted"} definition={DEFINITIONS.viewToStar} />
            </div>
            <Trend title="Prompt views per day" unit="prompt views" rows={rows} range={range} metric="prompt_views" />
            <Trend title="Prompt copies per day" unit="copies" rows={rows} range={range} metric="prompt_copies" />
            {names.ok ? (
              <>
                <PromptRanking title="Most viewed" rows={rows} range={range} metric="prompt_views" names={names.data} />
                <PromptRanking title="Most copied" rows={rows} range={range} metric="prompt_copies" names={names.data} />
                <PromptRanking title="Most starred" rows={rows} range={range} metric="stars_added" names={names.data} />
              </>
            ) : <LoadFailed what="Prompt rankings" />}

            <h2>Private library</h2>
            <Breakdown title="Actions on private prompts" items={breakdown(rows, range, "library_actions", "action")} name={(l) => ACTION[l] ?? l}
              note="Totals only. Which prompt or member is never recorded." />

            <h2>Saves</h2>
            <NotAvailable>Prompy has no action for saving another member&apos;s prompt, so there is nothing to count. Stars are the nearest.</NotAvailable>
          </>
        );
      }}
    </TrafficPage>
  );
}
