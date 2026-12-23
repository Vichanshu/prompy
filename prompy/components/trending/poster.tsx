import { cssImageUrl } from "@/lib/discovery/output-image";
import Link from "next/link";
import { StarButton, StarTally } from "@/components/star-button";
import type { TrendingEntry } from "@/lib/server/trending/read";
import { MovementBadge } from "./movement-badge";
import { PulseLine } from "./pulse-line";

/**
 * The top of the chart: the prompt's saved example fills the card, with a huge outlined number, the
 * title and the author on top. Only the first place carries the pulse. Cards never carry prompt text.
 */
export function Poster({ entry }: { entry: TrendingEntry }) {
  const { card } = entry;
  const href = `/prompt/${card.slug}`;
  const first = entry.position === 1;
  return (
    <article className={first ? "trend-poster trend-poster-first" : "trend-poster"}>
      <Link
        href={href}
        className="trend-poster-art"
        style={{ backgroundImage: cssImageUrl(card.outputImage) }}
        aria-label={`View ${card.title}`}
      >
        {card.isSample && <span className="sample-tag">Sample</span>}
      </Link>
      <span className="trend-numeral" aria-hidden="true">
        {entry.position}
      </span>
      <div className="trend-poster-body">
        <div className="trend-poster-top">
          <span className="trend-rank-label" aria-hidden="true">
            {entry.position}
          </span>
          <MovementBadge rank={entry.rank} prevRank={entry.prevRank} />
          {card.hub && <span className="trend-kicker">{card.hub.name}</span>}
        </div>
        <Link href={href} className="card-title-link">
          <h3>
            <span className="sr-only">Number {entry.position}: </span>
            {card.title}
          </h3>
        </Link>
        <div className="trend-poster-end">
          <span className="trend-poster-by">{card.author.name}</span>
          <PulseLine values={entry.spark} hot={first} />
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
      </div>
    </article>
  );
}
