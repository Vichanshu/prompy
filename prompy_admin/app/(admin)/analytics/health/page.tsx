import type { Metadata } from "next";
import Link from "next/link";

import { Metric } from "@/components/analytics/metric";
import { TrafficPage, type SearchParams } from "@/components/analytics/page-frame";
import { Breakdown, CountMetric, Trend } from "@/components/analytics/traffic";
import { TrendChart } from "@/components/analytics/trend-chart";
import { DEFINITIONS } from "@/lib/analytics/definitions";
import { SECTIONS, VITALS } from "@/lib/analytics/sections";
import { breakdown, latestDay, valueSeries, type TotalRow } from "@/lib/analytics/totals";

export const metadata: Metadata = { title: "Health" };

const ms = (value: number, vital: string) => (vital === "cls" ? String(value / 1000) : `${value} ms`);

/** The 75th percentile of one speed number: each measured day, and the latest day by device and page. */
function Vital({ rows, range, vital, name }: { rows: TotalRow[]; range: Parameters<typeof valueSeries>[1]; vital: string; name: string }) {
  const points = valueSeries(rows, range, "vital_p75", vital);
  const day = latestDay(points);
  if (!day) return <Metric label={name} value={null} note="Not measured in this range" definition={DEFINITIONS.vitals} />;
  const onDay = { ...range, from: day.day, to: day.day };
  const samples = valueSeries(rows, range, "vital_samples", vital).find((p) => p.day === day.day)?.value ?? 0;
  return (
    <>
      <Metric label={name} value={ms(day.value, vital)} note={`${day.day}, from ${samples} measurements`} definition={DEFINITIONS.vitals} />
      <TrendChart title={`${name} per day`} unit={vital === "cls" ? "thousandths" : "ms"} points={points} additive={false} />
      <Breakdown title={`${name} by device, ${day.day}`} items={breakdown(rows, onDay, "vital_p75", `${vital}_device`)} value={(total) => ms(total, vital)} />
      <Breakdown title={`${name} by page, ${day.day}, slowest first`} items={breakdown(rows, onDay, "vital_p75", `${vital}_route`)} value={(total) => ms(total, vital)} />
    </>
  );
}

export default function HealthPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <TrafficPage section="health" path="/analytics/health" title="Health" searchParams={searchParams} metrics={[...SECTIONS.health]}>
      {(rows, range) => (
        <>
          <h2>Errors</h2>
          <div className="tiles">
            <CountMetric label="Error pages shown" rows={rows} range={range} metric="client_errors" definition={DEFINITIONS.clientErrors} />
            <CountMetric label="Server errors" rows={rows} range={range} metric="server_errors" definition={DEFINITIONS.serverErrors} />
          </div>
          <Trend title="Server errors per day" unit="server errors" rows={rows} range={range} metric="server_errors" />
          <Breakdown title="Server errors by page or API route" items={breakdown(rows, range, "server_errors", "route")} />
          <Breakdown title="Server errors by kind" items={breakdown(rows, range, "server_errors", "kind")} />
          <Trend title="Error pages shown per day" unit="error pages" rows={rows} range={range} metric="client_errors" />
          <Breakdown title="Error pages by page" items={breakdown(rows, range, "client_errors", "route")} />

          <h2>Page speed</h2>
          <p className="muted">Lower is better. A range cannot be summed into one percentile, so the number shown is the latest measured day.</p>
          {VITALS.map((vital) => <Vital key={vital.key} rows={rows} range={range} vital={vital.key} name={vital.name} />)}

          <h2>Background work</h2>
          <p><Link href="/jobs">Cron and jobs</Link> shows every scheduled run, including the nightly analytics job. <Link href="/search">Search index</Link> shows indexing health.</p>
          <p className="muted">Uptime, timeouts, memory and database load are not seen by the app. Use the Vercel and Neon dashboards.</p>
        </>
      )}
    </TrafficPage>
  );
}
