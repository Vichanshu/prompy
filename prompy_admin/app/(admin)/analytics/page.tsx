import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { LoadFailed, NotAvailable } from "@/components/analytics/metric";
import { RangePicker } from "@/components/analytics/range-picker";
import { PublishingSection, ReviewSection, SignupSection, StarSection } from "@/components/analytics/record-sections";
import { parseRange } from "@/lib/analytics/range";
import { can } from "@/lib/auth/permissions";
import { dayText } from "@/lib/labels/rules";
import { anyLiveOrders } from "@/lib/server/orders";
import { load, publishingStats, reviewStats, signupStats, starStats } from "@/lib/server/analytics";
import { requireStaff } from "@/lib/server/auth/staff";

export const metadata: Metadata = { title: "Analytics" };

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const staff = await requireStaff();
  if (!can(staff.role, "analytics.view")) notFound();
  const now = new Date();
  const range = parseRange(await searchParams, now);
  const [signups, publishing, reviews, stars, live] = await Promise.all([
    load("signups", () => signupStats(range, range.previous)),
    load("publishing", () => publishingStats(range, range.previous)),
    load("reviews", () => reviewStats(range, range.previous)),
    load("stars", () => starStats(range, range.previous)),
    load("live orders", anyLiveOrders),
  ]);

  return (
    <section className="page">
      <span className="eyebrow">ANALYTICS</span>
      <h1>Analytics</h1>
      <p className="muted">Counted from Prompy&apos;s own records each time this page loads. Staff accounts, prompts owned by staff and the sample prompts are left out, except that stars members give to a staff prompt do count.</p>
      <RangePicker range={range} path="/analytics" today={dayText(now)} />

      <h2>Sign-ups</h2>
      {signups.ok ? <SignupSection data={signups.data} range={range} /> : <LoadFailed what="Sign-ups" />}

      <h2>Publishing</h2>
      {publishing.ok ? <PublishingSection data={publishing.data} range={range} /> : <LoadFailed what="Publishing" />}

      <h2>Review</h2>
      {reviews.ok ? <ReviewSection data={reviews.data} /> : <LoadFailed what="Review results" />}

      <h2>Stars</h2>
      {stars.ok ? <StarSection data={stars.data} range={range} /> : <LoadFailed what="Stars" />}

      <h2>Sales</h2>
      {!live.ok ? <LoadFailed what="Sales" /> : live.data ? (
        <p className="muted">Live orders and revenue are on the <Link href="/">overview</Link> and in <Link href="/orders?env=live">Orders</Link>.</p>
      ) : <NotAvailable>Payments are not live yet. Any order on record is a test, so it is not shown here as a sale.</NotAvailable>}

      <h2>Visits, searches and copies</h2>
      <NotAvailable>These reports are not on this page yet. They will count from the day tracking is switched on, and earlier days cannot be filled in.</NotAvailable>
    </section>
  );
}
