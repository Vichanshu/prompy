/** The guard, date range and coverage that the analytics pages about visits share. */
import { notFound } from "next/navigation";

import { AnalyticsExport } from "@/components/analytics/export-form";
import { LoadFailed } from "@/components/analytics/metric";
import { RangePicker } from "@/components/analytics/range-picker";
import { AnalyticsTabs, Coverage, TodaySoFar } from "@/components/analytics/traffic";
import { parseRange, type Range } from "@/lib/analytics/range";
import type { Section } from "@/lib/analytics/sections";
import type { TotalRow } from "@/lib/analytics/totals";
import { can } from "@/lib/auth/permissions";
import { dayText } from "@/lib/labels/rules";
import { load } from "@/lib/server/analytics";
import { requireStaff } from "@/lib/server/auth/staff";
import { loadStatuses, loadToday, loadTotals } from "@/lib/server/traffic";

export type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** Admins and the superadmin only, checked here on the server for every analytics page. */
export async function analyticsRange(searchParams: SearchParams): Promise<Range> {
  const staff = await requireStaff();
  if (!can(staff.role, "analytics.view")) notFound();
  return parseRange(await searchParams, new Date());
}

export async function TrafficPage({ section, path, title, searchParams, metrics, children }: {
  section: Section; path: string; title: string; searchParams: SearchParams; metrics: string[];
  children: (rows: TotalRow[], range: Range) => React.ReactNode | Promise<React.ReactNode>;
}) {
  const range = await analyticsRange(searchParams);
  const [totals, statuses, today] = await Promise.all([
    load("totals", () => loadTotals(range, metrics)),
    load("collection status", loadStatuses),
    load("today", loadToday),
  ]);
  return (
    <section className="page">
      <span className="eyebrow">ANALYTICS</span>
      <h1>{title}</h1>
      <AnalyticsTabs current={path} range={range} />
      <RangePicker range={range} path={path} today={dayText(new Date())} />
      {can((await requireStaff()).role, "analytics.export") ? <AnalyticsExport key={`${range.from}:${range.to}`} section={section} from={range.from} to={range.to} /> : null}
      {totals.ok && statuses.ok ? (
        <>
          <Coverage rows={totals.data} statuses={statuses.data} range={range} />
          {today.ok ? <TodaySoFar today={today.data} statuses={statuses.data} /> : <LoadFailed what="Today's numbers" />}
          {await children(totals.data, range)}
        </>
      ) : <LoadFailed what="These numbers" />}
    </section>
  );
}
