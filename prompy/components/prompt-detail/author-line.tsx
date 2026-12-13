import type { DetailAuthor } from "@/lib/prompt-detail/types";

/** Author shown beside the prompt. Creator pages are issue 7, so no link yet. */
export function AuthorLine({ author }: { author: DetailAuthor }) {
  return (
    <span className="detail-author">
      <span className="avatar small" aria-hidden="true">
        {author.initials}
      </span>
      <span>
        By <b>{author.name}</b>
        {author.handle && <span className="author-handle"> @{author.handle}</span>}
      </span>
      {author.official && <span className="official-badge">Prompy team author</span>}
    </span>
  );
}
