import Link from "next/link";
import type { DetailAuthor } from "@/lib/prompt-detail/types";
import { AuthorAvatar } from "@/components/profile/author-avatar";

/** Author shown beside the prompt, linked to their public profile. */
export function AuthorLine({ author }: { author: DetailAuthor }) {
  const name = author.href ? (
    <Link href={author.href} className="author-link">
      <b>{author.name}</b>
      <span className="author-handle"> @{author.handle}</span>
    </Link>
  ) : (
    <>
      <b>{author.name}</b>
      {author.handle && <span className="author-handle"> @{author.handle}</span>}
    </>
  );
  return (
    <span className="detail-author">
      <AuthorAvatar avatar={author.avatar} initials={author.initials} />
      <span>By {name}</span>
      {author.official && <span className="official-badge">Prompy team author</span>}
    </span>
  );
}
