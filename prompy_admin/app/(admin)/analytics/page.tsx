import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AnalyticsExport } from "@/components/analytics/export-form";
import { LoadFailed, NotAvailable } from "@/components/analytics/metric";
import { RangePicker } from "@/components/analytics/range-picker";
import { AnalyticsTabs, CountMetric, Coverage, TodaySoFar, Trend } from "@/components/analytics/traffic";
import { DEFINITIONS } from "@/lib/analytics/definitions";
import { SECTIONS } from "@/lib/analytics/sections";
import { PublishingSection, ReviewSection, SignupSection, StarSection } from "@/components/analytics/record-sections";
import { parseRange } from "@/lib/analytics/range";
import { can } from "@/lib/auth/permissions";
import { dayText } from "@/lib/labels/rules";
import { anyLiveOrders } from "@/lib/server/orders";
import { load, publishingStats, reviewStats, signupStats, starStats } from "@/lib/server/analytics";
import { requireStaff } from "@/lib/server/auth/staff";
import { loadStatuses, loadToday, loadTotals } from "@/lib/server/traffic";

export const metadata: Metadata = { title: "Analytics" };

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const staff = await requireStaff();
  if (!can(staff.role, "analytics.view")) notFound();
  const now = new Date();
  const range = parseRange(await searchParams, now);
  const [signups, publishing, reviews, stars, live, totals, statuses, today] = await Promise.all([
    load("signups", () => signupStats(range, range.previous)),
    load("publishing", () => publishingStats(range, range.previous)),
    load("reviews", () => reviewStats(range, range.previous)),
    load("stars", () => starStats(range, range.previous)),
    load("live orders", anyLiveOrders),
    load("totals", () => loadTotals(range, [...SECTIONS.overview])),
    load("collection status", loadStatuses),
    load("today", loadToday),
  ]);

  return (
    <section className="page">
      <span className="eyebrow">ANALYTICS</span>
      <h1>Analytics</h1>
      <p className="muted">Counted from Prompy&apos;s own records each time this page loads. Staff accounts, prompts owned by staff and the sample prompts are left out, except that stars members give to a staff prompt do count.</p>
      <AnalyticsTabs current="/analytics" range={range} />
      <RangePicker range={range} path="/analytics" today={dayText(now)} />
      {can(staff.role, "analytics.export") ? <AnalyticsExport key={`${range.from}:${range.to}`} section="overview" from={range.from} to={range.to} /> : null}

      <h2>Sign-ups</h2>
      {signups.ok ? <SignupSection data={signups.data} range={range} /> : <LoadFailed what="Sign-ups" />}

      <h2>Publishing</h2>
      {publishing.ok ? <PublishingSection data={publishing.data} range={range} /> : <LoadFailed what="Publishing" />}
      {totals.ok ? <Trend title="Submissions for review per day" unit="submissions" rows={totals.data} range={range} metric="submissions" /> : <LoadFailed what="Submissions" />}

      <h2>Review</h2>
      {reviews.ok ? <ReviewSection data={reviews.data} /> : <LoadFailed what="Review results" />}

      <h2>Stars</h2>
      {stars.ok ? <StarSection data={stars.data} range={range} /> : <LoadFailed what="Stars" />}

      <h2>Sales</h2>
      {!live.ok ? <LoadFailed what="Sales" /> : live.data ? (
        <p className="muted">Live orders and revenue are on the <Link href="/">overview</Link> and in <Link href="/orders?env=live">Orders</Link>.</p>
      ) : <NotAvailable>Payments are not live yet. Any order on record is a test, so it is not shown here as a sale.</NotAvailable>}

      <h2>Visits, searches and copies</h2>
      {totals.ok && statuses.ok ? (
        <>
          <Coverage rows={totals.data} statuses={statuses.data} range={range} />
          {today.ok ? <TodaySoFar today={today.data} statuses={statuses.data} /> : <LoadFailed what="Today's numbers" />}
          <div className="tiles">
            <CountMetric label="Page views" rows={totals.data} range={range} metric="page_views" definition={DEFINITIONS.pageViews} />
            <CountMetric label="Visitors a day" rows={totals.data} range={range} metric="visitors" average definition={DEFINITIONS.visitors} />
            <CountMetric label="Searches" rows={totals.data} range={range} metric="searches" definition={DEFINITIONS.searches} />
            <CountMetric label="Prompt copies" rows={totals.data} range={range} metric="prompt_copies" definition={DEFINITIONS.copies} />
          </div>
          <Trend title="Page views per day" unit="page views" rows={totals.data} range={range} metric="page_views" />
        </>
      ) : <LoadFailed what="Visit numbers" />}
    </section>
  );
}
