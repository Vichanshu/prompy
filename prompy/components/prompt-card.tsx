import Link from "next/link";
import { ArrowUpRight, LockKeyhole } from "lucide-react";
import type { PromptCardData } from "@/lib/discovery/types";
import { formatPrice } from "@/lib/config";
import { AuthorAvatar } from "@/components/profile/author-avatar";
import { tagHref } from "@/lib/discovery/query";
import { StarButton, StarTally } from "@/components/star-button";
import { PromptCardOutput } from "@/components/prompt-card-output";

const FALLBACK_IMAGE = "/images/categories.webp";

/** `refreshOnStar`: re-render the page after starring, for lists of your own stars. */
export function PromptCard({ prompt, refreshOnStar = false }: { prompt: PromptCardData; refreshOnStar?: boolean }) {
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
      {prompt.outputPreview ? (
        <PromptCardOutput
          href={href}
          title={prompt.title}
          type={prompt.type}
          excerpt={prompt.outputPreview}
          isSample={prompt.isSample}
        />
      ) : (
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
      )}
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
          {prompt.starCount === null ? (
            <StarTally count={null} />
          ) : (
            <StarButton
              // A fresh server answer (another page, a refresh) resets the button.
              key={`${prompt.starred ?? false}:${prompt.starCount}`}
              promptId={prompt.id}
              title={prompt.title}
              initialStarred={prompt.starred ?? false}
              initialCount={prompt.starCount}
              compact
              refreshOnChange={refreshOnStar}
            />
          )}
        </div>
      </div>
    </article>
  );
}
