import type { Metadata } from "next";

import { Metric } from "@/components/analytics/metric";
import { TrafficPage, type SearchParams } from "@/components/analytics/page-frame";
import { Breakdown, CountMetric, Trend } from "@/components/analytics/traffic";
import { DEFINITIONS } from "@/lib/analytics/definitions";
import { SECTIONS } from "@/lib/analytics/sections";
import { durationText } from "@/lib/analytics/range";
import { breakdown, series, sum } from "@/lib/analytics/totals";

export const metadata: Metadata = { title: "Acquisition" };

const METRICS = [...SECTIONS.acquisition];
const AREA: Record<string, string> = { public: "Public pages", app: "Signed-in app" };
const CHANNEL: Record<string, string> = { campaign: "Campaign link", referral: "Another website", direct: "Direct or unknown" };

export default function AcquisitionPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <TrafficPage section="acquisition" path="/analytics/acquisition" title="Acquisition" searchParams={searchParams} metrics={METRICS}>
      {(rows, range) => {
        const list = (metric: string, dimension: string) => breakdown(rows, range, metric, dimension);
        const known = (metric: string, dimension: string) => list(metric, dimension).filter((item) => item.label !== "unknown");
        const timed = sum(series(rows, range, "timed_sessions"));
        const seconds = sum(series(rows, range, "timed_session_seconds"));
        return (
          <>
            <div className="tiles">
              <CountMetric label="Page views" rows={rows} range={range} metric="page_views" definition={DEFINITIONS.pageViews} />
              <CountMetric label="Visitors a day" rows={rows} range={range} metric="visitors" average definition={DEFINITIONS.visitors} />
              <CountMetric label="Sessions" rows={rows} range={range} metric="sessions" definition={DEFINITIONS.sessions} />
              <Metric label="Average session length" value={timed ? durationText((seconds ?? 0) / timed) : null}
                note={timed ? `Over ${timed} sessions with two events or more` : "No session with a measurable length"} definition={DEFINITIONS.duration} />
            </div>
            <Trend title="Page views per day" unit="page views" rows={rows} range={range} metric="page_views" />
            <Trend title="Visitors per day" unit="visitors" rows={rows} range={range} metric="visitors" />
            <Breakdown title="Page views: public and signed-in" items={list("page_views", "area")} name={(l) => AREA[l] ?? l} />
            <Breakdown title="Sessions by channel" items={list("sessions", "channel")} name={(l) => CHANNEL[l] ?? l} />
            <Breakdown title="Referring sites" items={known("sessions", "referrer")} />
            <Breakdown title="Campaign sources" items={known("sessions", "source")} />
            <Breakdown title="Campaign mediums" items={known("sessions", "medium")} />
            <Breakdown title="Campaign names" items={known("sessions", "campaign")} />
            <Breakdown title="Landing pages" items={list("sessions", "landing")} note="A shared link that asked the visitor to sign in counts as the page it pointed to." />
            <Breakdown title="Exit pages" items={list("sessions", "exit")} />
            <Breakdown title="Page views by page" items={list("page_views", "route")} />
            <Breakdown title="Devices" items={list("page_views", "device")} />
            <Breakdown title="Browsers" items={list("page_views", "browser")} />
            <Breakdown title="Operating systems" items={list("page_views", "os")} />
            <Breakdown title="Countries" items={list("page_views", "country")} />
          </>
        );
      }}
    </TrafficPage>
  );
}
