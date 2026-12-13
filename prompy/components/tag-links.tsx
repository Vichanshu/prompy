import Link from "next/link";
import { tagHref } from "@/lib/discovery/query";
import type { TagLink } from "@/lib/discovery/types";

/**
 * A wrapping list of tags, each linking to its tag page. Pass `linked={false}`
 * for an unpublished prompt: its tags may have no public page yet.
 */
export function TagLinks({
  tags,
  label,
  hash = false,
  linked = true,
}: {
  tags: TagLink[];
  label: string;
  /** Show names as #name (topic tags) rather than plain (AI tools). */
  hash?: boolean;
  linked?: boolean;
}) {
  return (
    <ul className="tag-links" aria-label={label}>
      {tags.map((tag) => {
        const text = `${hash ? "#" : ""}${tag.name}`;
        return (
          <li key={tag.slug}>
            {linked ? <Link href={tagHref(tag.slug)}>{text}</Link> : <span>{text}</span>}
          </li>
        );
      })}
    </ul>
  );
}
