import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { LibraryRow } from "@/components/library/library-row";
import { sectionHref, type DashboardSection } from "@/lib/dashboard/sections";
import type { LibraryItem } from "@/lib/library/types";
import type { DashboardFrame, DashboardOverview } from "@/lib/server/dashboard";
import { StatTiles } from "./stat-tiles";

function RowGroup({
  id,
  eyebrow,
  title,
  items,
  empty,
  more,
}: {
  id: string;
  eyebrow: string;
  title: string;
  items: LibraryItem[];
  empty: string;
  more: { section: DashboardSection; label: string };
}) {
  return (
    <section className="dashboard-group" aria-labelledby={id}>
      <div className="library-content-top">
        <div>
          <span className="eyebrow">{eyebrow}</span>
          <h2 id={id}>{title}</h2>
        </div>
        <Link href={sectionHref(more.section)} className="text-link">
          {more.label} <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </div>
      {items.length ? (
        <ul className="local-list">
          {items.map((item) => (
            <LibraryRow key={item.id} item={item} />
          ))}
        </ul>
      ) : (
        <p className="profile-empty">{empty}</p>
      )}
    </section>
  );
}

/** The dashboard's first page: numbers, what to pick up next, and what is doing well. */
export function Overview({ frame, overview }: { frame: DashboardFrame; overview: DashboardOverview }) {
  return (
    <div id="library-results" tabIndex={-1} className="dashboard-overview">
      <h2 className="sr-only">Overview</h2>
      <StatTiles frame={frame} overview={overview} />
      <RowGroup
        id="recent-heading"
        eyebrow="CONTINUE"
        title="Recently edited"
        items={overview.recent}
        empty="Nothing in progress. Start a new prompt when you're ready."
        more={{ section: frame.counts.drafts > 0 ? "drafts" : "private", label: "All drafts and private prompts" }}
      />
      <RowGroup
        id="top-heading"
        eyebrow="DOING WELL"
        title="Most starred"
        items={overview.top}
        empty="Your published prompts will appear here, most starred first."
        more={{ section: "published", label: "All published" }}
      />
    </div>
  );
}
