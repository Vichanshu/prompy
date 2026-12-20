import Link from "next/link";
import type { HubSummary } from "@/lib/discovery/types";
import { HubScroller } from "@/components/browse/hub-scroller";
import { trendingHref } from "@/lib/trending/href";
import { PERIODS, PERIOD_LABELS, type Period } from "@/lib/trending/rules";

/** The period switch and the hub chips. Plain links, so they work without JavaScript and each view has an address. */
export function TrendingFilters({ period, hub, hubs }: { period: Period; hub?: string; hubs: HubSummary[] }) {
  return (
    <div className="trend-filters">
      <nav className="trend-periods" aria-label="Period">
        {PERIODS.map((value) => (
          <Link
            key={value}
            href={trendingHref({ period: value, hub })}
            className={value === period ? "trend-period active" : "trend-period"}
            aria-current={value === period ? "page" : undefined}
          >
            {PERIOD_LABELS[value]}
          </Link>
        ))}
      </nav>
      {hubs.length > 0 && (
        <HubScroller>
          <Link
            href={trendingHref({ period })}
            className={hub ? "hub-chip" : "hub-chip active"}
            aria-current={hub ? undefined : "page"}
          >
            All hubs
          </Link>
          {hubs.map((item) => (
            <Link
              key={item.slug}
              href={trendingHref({ period, hub: item.slug })}
              className={hub === item.slug ? "hub-chip active" : "hub-chip"}
              aria-current={hub === item.slug ? "page" : undefined}
            >
              {item.name}
            </Link>
          ))}
        </HubScroller>
      )}
    </div>
  );
}
