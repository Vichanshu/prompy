import Link from "next/link";
import { browseHref, type BrowseFilters, type BrowseSort } from "@/lib/discovery/query";
import type { HubSummary } from "@/lib/discovery/types";
import { HubScroller } from "./hub-scroller";

/** One-tap hub switcher shown above the Explore results. */
export function HubChips({
  hubs,
  basePath,
  filters,
  sort,
  activeHub,
}: {
  hubs: HubSummary[];
  basePath: string;
  filters: BrowseFilters;
  sort: BrowseSort;
  activeHub?: string;
}) {
  const hrefFor = (hub?: string) =>
    browseHref(basePath, { filters, sort }, { hub, cursor: undefined });
  return (
    <HubScroller>
      <Link
        href={hrefFor()}
        className={activeHub ? "hub-chip" : "hub-chip active"}
        aria-current={activeHub ? undefined : "page"}
      >
        All hubs
      </Link>
      {hubs.map((hub) => (
        <Link
          key={hub.slug}
          href={hrefFor(hub.slug)}
          className={activeHub === hub.slug ? "hub-chip active" : "hub-chip"}
          aria-current={activeHub === hub.slug ? "page" : undefined}
        >
          {hub.name}
          <span>{hub.promptCount}</span>
        </Link>
      ))}
    </HubScroller>
  );
}
