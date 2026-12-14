import Link from "next/link";
import { sectionHref } from "@/lib/dashboard/sections";
import type { DashboardFrame, DashboardOverview } from "@/lib/server/dashboard";

type Tile = { label: string; value: number; note: string; href?: string };

const n = (value: number) => value.toLocaleString("en-IN");

/** Headline numbers. All are real counts from the database. */
export function StatTiles({ frame, overview }: { frame: DashboardFrame; overview: DashboardOverview }) {
  const { stages, counts } = frame;
  const inProgress = stages.ready + stages.in_review + stages.changes_requested + stages.not_approved;
  const tiles: Tile[] = [
    { label: "Followers", value: overview.followers, note: `Following ${n(overview.following)}` },
    { label: "Stars received", value: overview.starsReceived, note: "On your published work" },
    {
      label: "Published",
      value: stages.published,
      note: stages.archived ? `${n(stages.archived)} archived` : "Live in the catalog",
      href: sectionHref("published"),
    },
    {
      label: "Drafts",
      value: inProgress,
      note: stages.in_review ? `${n(stages.in_review)} in review` : `${n(stages.ready)} ready to publish`,
      href: sectionHref("drafts"),
    },
    { label: "Private", value: counts.private, note: "Only you can see these", href: sectionHref("private") },
    { label: "Starred", value: counts.starred, note: "Public prompts you starred", href: sectionHref("starred") },
    { label: "Purchases", value: counts.purchases, note: "Paid prompts you own", href: sectionHref("purchases") },
  ];
  return (
    <ul className="stat-tiles" aria-label="Your numbers">
      {tiles.map((tile) => {
        const body = (
          <>
            <span className="eyebrow">{tile.label}</span>
            <strong>{n(tile.value)}</strong>
            <small>{tile.note}</small>
          </>
        );
        return (
          <li key={tile.label}>
            {tile.href ? (
              <Link href={tile.href} className="stat-tile">
                {body}
              </Link>
            ) : (
              <div className="stat-tile">{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
