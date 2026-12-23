import { cssImageUrl } from "@/lib/discovery/output-image";
import Link from "next/link";
import { Flame } from "lucide-react";
import { StarButton, StarTally } from "@/components/star-button";
import type { HotEntry } from "@/lib/server/trending/hot";
import { HOT_HOURS } from "@/lib/trending/rules";

/** Hot right now: prompts gaining stars fastest over the last two days, shown as a row of cards. */
export function HotRow({ entries }: { entries: HotEntry[] }) {
  if (!entries.length) return null;
  return (
    <section className="trend-hot site-shell" aria-labelledby="trend-hot-title">
      <div className="trend-hot-head">
        <span className="trend-flame" aria-hidden="true">
          <Flame size={22} />
        </span>
        <div>
          <h2 id="trend-hot-title">Catching fire</h2>
          <p>Blowing up in the last {HOT_HOURS} hours.</p>
        </div>
      </div>
      <ul className="trend-hot-list">
        {entries.map(({ card, stars48 }) => (
          <li key={card.id} className="trend-hot-card">
            <Link
              href={`/prompt/${card.slug}`}
              className="trend-hot-art"
              style={{ backgroundImage: cssImageUrl(card.outputImage) }}
              aria-label={`View ${card.title}`}
            >
              <span className="trend-hot-gain">+{stars48} stars</span>
            </Link>
            <div className="trend-hot-body">
              <Link href={`/prompt/${card.slug}`} className="trend-row-title">
                {card.title}
              </Link>
              <div className="trend-hot-end">
                <span className="trend-hot-by">{card.author.name}</span>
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
          </li>
        ))}
      </ul>
    </section>
  );
}
