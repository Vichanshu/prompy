/** Shared parts of the visit, search and prompt pages (issues #105, #106). */
import Link from "next/link";

import { Bar } from "@/components/bar";
import type { Range } from "@/lib/analytics/range";
import { compareNote, coverage, dailyAverage, series, sum, todayState, type Item, type Status, type Today, type TotalRow } from "@/lib/analytics/totals";
import { dayText } from "@/lib/labels/rules";
import { barWidth } from "@/lib/overview/rules";
import { Metric } from "./metric";
import { TrendChart } from "./trend-chart";

const TABS = [
  ["/analytics", "Overview"], ["/analytics/acquisition", "Acquisition"], ["/analytics/engagement", "Engagement"],
  ["/analytics/discovery", "Discovery"], ["/analytics/prompts", "Prompts"], ["/analytics/health", "Health"],
] as const;

/** The pages of Analytics, keeping the chosen dates. */
export function AnalyticsTabs({ current, range }: { current: string; range: Range }) {
  const query = range.preset ? `?days=${range.preset}` : `?from=${range.from}&to=${range.to}`;
  return (
    <nav aria-label="Analytics pages" className="tabs">
      {TABS.map(([href, label]) => (
        <Link key={href} href={`${href}${query}`} aria-current={href === current ? "page" : undefined} className="link-button">{label}</Link>
      ))}
    </nav>
  );
}

/** When collection started, and which days of the range are missing or incomplete. */
export function Coverage({ rows, statuses, range }: { rows: TotalRow[]; statuses: Status[]; range: Range }) {
  const { since, measured, missing, incomplete } = coverage(rows, statuses, range, dayText(new Date()));
  if (!since) {
    return <p className="notice-unavailable"><strong>Nothing collected yet.</strong> Collection is off until the privacy notice is approved and <code>ANALYTICS_ENABLED</code> is set. Days before that can never be filled in.</p>;
  }
  return (
    <p className="muted">
      Collecting since {since}. {measured} finished days of this range have totals.
      {missing ? ` ${missing} have none (before collection, switched off, or the nightly job has not run): they show as not available, not as zero.` : ""}
      {incomplete.length ? ` Incomplete, because events were lost: ${incomplete.join(", ")}.` : ""}
    </p>
  );
}

/** Today so far. It is not part of the figures below. */
export function TodaySoFar({ today, statuses }: { today: Today; statuses: Status[] }) {
  const state = todayState(statuses, today);
  if (state === "never") return null;
  if (state !== "counted") {
    return (
      <p className="muted">
        <strong>Today so far (UTC):</strong> not available. {state === "off" ? "Collection was switched off." : "Nothing is counted yet: either nobody has visited since 00:00 or collection is off."}
      </p>
    );
  }
  return (
    <p className="muted">
      <strong>Today so far (UTC):</strong> {today.page_views} page views, {today.visitors} visitors, {today.sign_ins} sign-ins, {today.searches} searches, {today.prompt_copies} prompt copies. Not included below until the day is over.
    </p>
  );
}

/** A counted number: the sum of the range, or the average of a day, with the period before. */
export function CountMetric({ label, rows, range, metric, definition, average = false }: { label: string; rows: TotalRow[]; range: Range; metric: string; definition: string; average?: boolean }) {
  const points = series(rows, range, metric);
  return (
    <Metric label={label} value={average ? dailyAverage(points) : sum(points)} note={compareNote(points, series(rows, range.previous, metric))} definition={definition} />
  );
}

export function Trend({ title, unit, rows, range, metric }: { title: string; unit: string; rows: TotalRow[]; range: Range; metric: string }) {
  return <TrendChart title={title} unit={unit} points={series(rows, range, metric)} />;
}

const SHOWN = 10;

/** The largest labels of one metric. `name` turns a stored label into words. */
export function Breakdown({ title, items, name = (label) => label, value = String, note }: {
  title: string; items: Item[]; name?: (label: string) => string; value?: (total: number) => string; note?: string;
}) {
  return (
    <div className="chart">
      <p className="chart-title">{title}</p>
      {note ? <p className="muted">{note}</p> : null}
      {items.length ? items.slice(0, SHOWN).map((item) => (
        <div key={item.label} className="bar-row">
          <span className="break">{name(item.label)}</span>
          <Bar percent={barWidth(item.total, items[0].total)} />
          <span className="bar-count">{value(item.total)}</span>
        </div>
      )) : <p className="muted">Nothing counted in this range.</p>}
      {items.length > SHOWN ? <p className="muted">The {SHOWN} largest of {items.length} are shown.</p> : null}
    </div>
  );
}
