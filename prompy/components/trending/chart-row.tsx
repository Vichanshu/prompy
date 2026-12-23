import { cssImageUrl } from "@/lib/discovery/output-image";
import Link from "next/link";
import { StarButton, StarTally } from "@/components/star-button";
import type { TrendingEntry } from "@/lib/server/trending/read";
import { MovementBadge } from "./movement-badge";
import { PulseLine } from "./pulse-line";

/** One line of the chart: the number, a thumbnail, the title with its author, and the star. */
export function ChartRow({ entry }: { entry: TrendingEntry }) {
  const { card } = entry;
  const href = `/prompt/${card.slug}`;
  return (
    <li className="trend-row">
      <span className="trend-row-number">
        <span className="sr-only">Number </span>
        {String(entry.position).padStart(2, "0")}
      </span>
      <MovementBadge rank={entry.rank} prevRank={entry.prevRank} />
      <Link
        href={href}
        className="trend-row-thumb"
        style={{ backgroundImage: cssImageUrl(card.outputImage) }}
        aria-label={`View ${card.title}`}
        tabIndex={-1}
      />
      <div className="trend-row-main">
        <Link href={href} className="trend-row-title">
          {card.title}
        </Link>
        <p className="trend-row-meta">
          {card.hub && <span>{card.hub.name}</span>}
          <span>{card.author.name}</span>
          <span className={card.access === "free" ? "access-tag free" : "access-tag paid"}>
            {card.access === "free" ? "Free" : "Paid"}
          </span>
          {card.isSample && <span className="sample-tag-inline">Sample</span>}
        </p>
      </div>
      <PulseLine values={entry.spark} />
      <div className="trend-row-star">
        {card.starCount === null ? (
          <StarTally count={null} />
        ) : (
          <StarButton
            key={`${card.starred ?? false}:${card.starCount}`}
            promptId={card.id}
            title={card.title}
            initialStarred={card.starred ?? false}
            initialCount={card.starCount}
            compact
            refreshOnChange
          />
        )}
      </div>
    </li>
  );
}
