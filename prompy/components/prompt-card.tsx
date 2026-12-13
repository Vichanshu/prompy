import Link from "next/link";
import { ArrowUpRight, LockKeyhole, Star } from "lucide-react";
import type { PromptCardData } from "@/lib/discovery/types";
import { formatPrice } from "@/lib/config";
import { AuthorAvatar } from "@/components/profile/author-avatar";
import { tagHref } from "@/lib/discovery/query";

const FALLBACK_IMAGE = "/images/categories.webp";

export function PromptCard({ prompt }: { prompt: PromptCardData }) {
  const href = `/prompt/${prompt.slug}`;
  const { author } = prompt;
  const authorInner = (
    <>
      <AuthorAvatar avatar={author.avatar} initials={author.initials} />
      <span>{author.name}</span>
      {author.official && (
        <span className="official-dot" title="Prompy team author" />
      )}
    </>
  );
  return (
    <article className="prompt-card">
      <Link
        href={href}
        className="prompt-card-art"
        style={{ backgroundImage: `url(${prompt.hub?.image ?? FALLBACK_IMAGE})` }}
        aria-label={`View ${prompt.title}`}
      >
        <span className="art-corner">P / {prompt.type.toUpperCase()}</span>
        {prompt.isSample && <span className="sample-tag">Sample</span>}
        <ArrowUpRight className="art-arrow" size={20} />
      </Link>
      <div className="prompt-card-body">
        <div className="card-kicker">
          {prompt.hub ? (
            <Link href={`/hubs/${prompt.hub.slug}`} className="card-hub-link">
              {prompt.hub.name}
            </Link>
          ) : (
            <span>Explore</span>
          )}
          <span
            className={
              prompt.access === "free" ? "access-tag free" : "access-tag paid"
            }
          >
            {prompt.access === "free" || prompt.priceMinor === null ? (
              "Free"
            ) : (
              <>
                <LockKeyhole size={12} aria-hidden="true" />
                <span className="sr-only">Paid, </span>
                {formatPrice(prompt.priceMinor, prompt.currency ?? undefined)}
              </>
            )}
          </span>
        </div>
        <Link href={href} className="card-title-link">
          <h3>{prompt.title}</h3>
        </Link>
        <p>{prompt.summary}</p>
        <ul className="card-tags" aria-label="Tags">
          {prompt.tags.slice(0, 2).map((tag) => (
            <li key={tag.slug}>
              <Link href={tagHref(tag.slug)}>#{tag.name}</Link>
            </li>
          ))}
        </ul>
        <div className="card-end">
          {author.href ? (
            <Link href={author.href} className="card-author">
              {authorInner}
            </Link>
          ) : (
            <span className="card-author">{authorInner}</span>
          )}
          <StarTally count={prompt.starCount} />
        </div>
      </div>
    </article>
  );
}

/** Read-only public star count. Starring itself lives on the detail page. */
function StarTally({ count }: { count: number | null }) {
  const label =
    count === null
      ? "Star count not available for sample content"
      : `${count} ${count === 1 ? "star" : "stars"}`;
  return (
    <span className="star-tally" title={label}>
      <Star size={15} aria-hidden="true" />
      <span aria-hidden="true">{count ?? "—"}</span>
      <span className="sr-only">{label}</span>
    </span>
  );
}
