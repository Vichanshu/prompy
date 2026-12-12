import Link from "next/link";
import { ArrowUpRight, LockKeyhole } from "lucide-react";
import type { PublicPrompt } from "@/lib/domain";
import { getCreator, getHub } from "@/lib/catalog";
import { formatPrice } from "@/lib/config";
import { StarButton } from "./star-button";

export function PromptCard({ prompt }: { prompt: PublicPrompt }) {
  const creator = getCreator(prompt.creatorId);
  const hub = getHub(prompt.hub);
  return (
    <article className="prompt-card">
      <Link
        href={`/prompt/${prompt.slug}`}
        className="prompt-card-art"
        style={{ backgroundImage: `url(${prompt.image})` }}
        aria-label={`View ${prompt.title}`}
      >
        <span className="art-corner">P / {prompt.type.toUpperCase()}</span>
        <ArrowUpRight className="art-arrow" size={20} />
      </Link>
      <div className="prompt-card-body">
        <div className="card-kicker">
          <span>{hub?.name ?? "Explore"}</span>
          <span
            className={
              prompt.access === "free" ? "access-tag free" : "access-tag paid"
            }
          >
            {prompt.access === "free" ? (
              "Free"
            ) : (
              <>
                <LockKeyhole size={12} /> Demo {formatPrice(prompt.priceMinor)}
              </>
            )}
          </span>
        </div>
        <Link href={`/prompt/${prompt.slug}`} className="card-title-link">
          <h3>{prompt.title}</h3>
        </Link>
        <p>{prompt.description}</p>
        <div className="card-tags">
          {prompt.tags.slice(0, 2).map((tag) => (
            <span key={tag}>#{tag}</span>
          ))}
        </div>
        <div className="card-end">
          <Link
            href={`/creator/${creator?.id ?? "prompy-studio"}`}
            className="card-author"
          >
            <span className="avatar small">{creator?.initials ?? "P"}</span>
            <span>{creator?.name ?? "Prompy Studio"}</span>
            {creator?.official && (
              <span className="official-dot" title="Prompy team author" />
            )}
          </Link>
          <StarButton id={prompt.id} compact />
        </div>
      </div>
    </article>
  );
}
