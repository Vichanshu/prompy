import type { Metadata } from "next";
import Link from "next/link";

import { NotAvailable } from "@/components/analytics/metric";
import { analyticsRange, type SearchParams } from "@/components/analytics/page-frame";
import { AnalyticsTabs } from "@/components/analytics/traffic";

export const metadata: Metadata = { title: "Health" };

export default async function HealthPage({ searchParams }: { searchParams: SearchParams }) {
  const range = await analyticsRange(searchParams);
  return (
    <section className="page">
      <span className="eyebrow">ANALYTICS</span>
      <h1>Health</h1>
      <AnalyticsTabs current="/analytics/health" range={range} />
      <h2>Page speed and errors</h2>
      <NotAvailable>Prompy does not send page speed or error events yet (issue #104).</NotAvailable>
      <h2>Background work</h2>
      <p><Link href="/jobs">Cron and jobs</Link> shows every scheduled run, including the nightly analytics job. <Link href="/search">Search index</Link> shows indexing health.</p>
      <p className="muted">Uptime, timeouts, memory and database load are not seen by the app. Use the Vercel and Neon dashboards.</p>
    </section>
  );
}
