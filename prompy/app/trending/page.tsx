import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireSession } from "@/lib/auth/session";
import { listHubs } from "@/lib/server/discovery";
import { serverEnv } from "@/lib/server/env";
import { withViewerStars } from "@/lib/server/stars";
import { readHot } from "@/lib/server/trending/hot";
import { readChart, type TrendingEntry } from "@/lib/server/trending/read";
import { trendingHref } from "@/lib/trending/href";
import {
  PAGE_SIZE,
  PERIOD_LABELS,
  POSTER_COUNT,
  parsePage,
  parsePeriod,
} from "@/lib/trending/rules";
import { EmptyState } from "@/components/ui/empty-state";
import { ChartPager } from "@/components/trending/chart-pager";
import { ChartRow } from "@/components/trending/chart-row";
import { TrendingFilters } from "@/components/trending/filters";
import { HotRow } from "@/components/trending/hot-row";
import { Poster } from "@/components/trending/poster";

type Params = Promise<Record<string, string | string[] | undefined>>;
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

const DESCRIPTION =
  "The prompts people are starring and copying right now, ranked and updated every night. See what moved up, what is new and what is catching fire.";

export async function generateMetadata({ searchParams }: { searchParams: Params }): Promise<Metadata> {
  const query = await searchParams;
  const period = parsePeriod(first(query.period));
  const title = `Trending prompts ${period === "week" ? "this week" : "this month"}`;
  return {
    metadataBase: serverEnv.authUrl ? new URL(serverEnv.authUrl) : undefined,
    title,
    description: DESCRIPTION,
    // One address per period: a hub or page of the same chart points at it.
    alternates: { canonical: trendingHref({ period }) },
    openGraph: { type: "website", siteName: "Prompy", title, description: DESCRIPTION, url: trendingHref({ period }) },
    twitter: { card: "summary", title, description: DESCRIPTION },
  };
}

const TAGLINES = {
  week: "The prompts everyone is starring this week. Steal one before your team does.",
  month: "The prompts that owned the month. Proven by people, not by us.",
} as const;

export default async function TrendingPage({ searchParams }: { searchParams: Params }) {
  const query = await searchParams;
  const period = parsePeriod(first(query.period));
  const page = parsePage(first(query.page));
  const session = await requireSession(trendingHref({ period, hub: first(query.hub), page }));

  const hubs = await listHubs();
  const requestedHub = first(query.hub);
  const hub = hubs.some((item) => item.slug === requestedHub) ? requestedHub : undefined;
  const [chart, hot] = await Promise.all([readChart(period, hub, page), page === 1 && !hub ? readHot() : Promise.resolve([])]);

  // A saved link to a page the chart no longer reaches goes to its last page.
  if (page > 1 && chart.total > 0 && chart.entries.length === 0) {
    redirect(trendingHref({ period, hub, page: Math.ceil(chart.total / PAGE_SIZE) }));
  }

  // One lookup tells which of these the signed-in person has starred.
  const starred = await withViewerStars(
    [...chart.entries.map((entry) => entry.card), ...hot.map((entry) => entry.card)],
    session.user.id,
  );
  const withStar = new Map(starred.map((card) => [card.id, card]));
  const entries: TrendingEntry[] = chart.entries.map((entry) => ({ ...entry, card: withStar.get(entry.card.id) ?? entry.card }));
  const hotEntries = hot.map((entry) => ({ ...entry, card: withStar.get(entry.card.id) ?? entry.card }));

  const posters = page === 1 ? entries.slice(0, POSTER_COUNT) : [];
  const rows = page === 1 ? entries.slice(POSTER_COUNT) : entries;

  return (
    <main className="trending">
      <section className="trend-hero site-shell">
        <span className="eyebrow">THE CHART</span>
        <h1>
          Trending<em>.</em>
        </h1>
        <p>{TAGLINES[period]}</p>
        <TrendingFilters period={period} hub={hub} hubs={hubs} />
      </section>

      {entries.length === 0 ? (
        <div className="site-shell">
          <EmptyState
            title="Nothing is trending yet"
            description={`The chart is warming up. Star the prompts you love and watch them climb ${PERIOD_LABELS[period].toLowerCase()}.`}
            href="/explore"
            action="Explore prompts"
          />
        </div>
      ) : (
        <>
          {posters.length > 0 && (
            <section className="trend-posters site-shell" aria-label="The top of the chart">
              {posters.map((entry) => (
                <Poster key={entry.card.id} entry={entry} />
              ))}
            </section>
          )}
          {rows.length > 0 && (
            <section className="site-shell" aria-labelledby="trend-more-title">
              <div className="trend-section-head">
                <h2 id="trend-more-title">
                  Climbing <em>fast</em>
                </h2>
                <p>Next in line for the top.</p>
              </div>
              <ol className="trend-chart" start={rows[0].position}>
                {rows.map((entry) => (
                  <ChartRow key={entry.card.id} entry={entry} />
                ))}
              </ol>
            </section>
          )}
          <div className="site-shell">
            <ChartPager period={period} hub={hub} page={page} total={chart.total} />
          </div>
        </>
      )}

      <HotRow entries={hotEntries} />
    </main>
  );
}
