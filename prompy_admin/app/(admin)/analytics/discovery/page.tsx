import type { Metadata } from "next";

import { LoadFailed, Metric } from "@/components/analytics/metric";
import { TrafficPage, type SearchParams } from "@/components/analytics/page-frame";
import { Breakdown, CountMetric, Trend } from "@/components/analytics/traffic";
import { DEFINITIONS } from "@/lib/analytics/definitions";
import { breakdown, rate, series, sum } from "@/lib/analytics/totals";
import { load } from "@/lib/server/analytics";
import { hubNames } from "@/lib/server/traffic";

export const metadata: Metadata = { title: "Discovery" };

const METRICS = ["searches", "text_searches", "text_searches_empty", "searches_opened", "hub_views", "prompt_views"];
const PLACE: Record<string, string> = { explore: "Explore", hub: "A hub", tag: "A tag", skills: "Skills", workflows: "Workflows" };

export default function DiscoveryPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <TrafficPage path="/analytics/discovery" title="Discovery" searchParams={searchParams} metrics={METRICS}>
      {async (rows, range) => {
        const hubs = await load("hub names", hubNames);
        const total = (metric: string) => sum(series(rows, range, metric));
        const empty = rate(total("text_searches_empty"), total("text_searches"));
        const opened = rate(total("searches_opened"), total("searches"));
        const list = (metric: string, dimension: string) => breakdown(rows, range, metric, dimension);
        return (
          <>
            <div className="tiles">
              <CountMetric label="Searches" rows={rows} range={range} metric="searches" definition={DEFINITIONS.searches} />
              <Metric label="Searches with no result" value={empty?.value ?? null} note={empty?.note ?? "No search with text"} definition={DEFINITIONS.noResult} />
              <Metric label="Searches that led to a prompt" value={opened?.value ?? null} note={opened?.note ?? "No search counted"} definition={DEFINITIONS.searchOpened} />
              <CountMetric label="Hub visits" rows={rows} range={range} metric="hub_views" definition={DEFINITIONS.hubViews} />
            </div>
            <Trend title="Searches per day" unit="searches" rows={rows} range={range} metric="searches" />
            <Breakdown title="Where searches happen" items={list("searches", "place")} name={(l) => PLACE[l] ?? l} />
            <Breakdown title="Filters used" items={list("searches", "filter")} />
            <Breakdown title="Results per search" items={list("searches", "results")} />
            <Breakdown title="Search kind" items={list("searches", "mode")} />
            <Breakdown title="Where prompts are opened from" items={list("prompt_views", "from")}
              name={(l) => (l === "unknown" ? "A link from outside, or a new page load" : l)} />
            {hubs.ok ? <Breakdown title="Most visited hubs" items={list("hub_views", "hub")} name={(l) => hubs.data.get(l) ?? "A hub that was removed"} /> : <LoadFailed what="Hub names" />}
          </>
        );
      }}
    </TrafficPage>
  );
}
